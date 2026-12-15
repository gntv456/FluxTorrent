//! 真连 Redis 的协议测试。`TEST_REDIS_URL` 未设置则整组跳过（CI 无 Redis，
//! 不该因此变红）。
//!
//! ⚠ 只能对**独占的临时 Redis** 跑（如 `docker run --rm -p 16379:6379 redis:7-alpine`
//! 后设 `TEST_REDIS_URL=redis://host.docker.internal:16379`）：被测函数用的是
//! 模块常量键名，本组的清理步骤会 `DEL flux:tsnap:*` 与 `flux:tracker:peers`
//! ——对着共享库跑等于删掉线上快照。
//!
//! 钉的是读代码证明不了的那条保证：**恢复方永远读不到半批**。
//!
//! 全部用例经 `SnapshotLoop` 驱动（与生产快照循环同构）：每轮开头先等上一轮
//! 的旧空间清理完成。直接调 `write_snapshot` 会留下没人等的清理任务，2 秒后
//! 它会删掉一个空间——落到别的用例里就是删别人的数据。
//!
//! 全部用例（含子模块 legacy）共用同一组常量键，cargo 默认并行跑 ⇒ 必须
//! 串行化，否则各自开头的 wipe() 会互相清掉对方的数据（首轮实测：四个
//! 用例的断言值恰好各多出「别的用例放进去的条数」）。全程持一把异步锁。
use super::*;
use std::sync::{Arc, OnceLock};
use tokio::sync::{Mutex, OwnedMutexGuard};

mod actix_runtime;
mod legacy;
mod oom;
mod ordering;
mod plan;

static SERIAL: OnceLock<Arc<Mutex<()>>> = OnceLock::new();

/// 全程持有到用例结束：全部用例共用常量键，并行会互相 wipe。
async fn lock_serial() -> OwnedMutexGuard<()> {
    SERIAL
        .get_or_init(|| Arc::new(Mutex::new(())))
        .clone()
        .lock_owned()
        .await
}

async fn conn() -> Option<redis::aio::ConnectionManager> {
    let url = std::env::var("TEST_REDIS_URL").ok()?;
    redis::Client::open(url)
        .ok()?
        .get_connection_manager()
        .await
        .ok()
}

fn mk(ih: &str, pid: &str, user: i64) -> Peer {
    let mut p = Peer {
        key: crate::peers::PeerKey {
            info_hash: ih.into(),
            peer_id: pid.into(),
        },
        v4: None,
        v6: None,
        uploaded: 0,
        downloaded: 0,
        left: 0,
        last_seen: chrono::Utc::now(),
        user_id: user,
        connectable: crate::peers::CONN_UNTESTED,
    };
    // 必须带监听端点：`snapshot()` 不下发无端点/port=0 的 peer，
    // 而真实快照里的 peer 也一定有端点。缺了它断言辅助会恒取到空。
    p.set_endpoint("10.0.0.1", 51413);
    p
}

/// 造一张表：`(info_hash, [peer_id…])`。
fn table(specs: &[(&str, &[&str])]) -> PeerTable {
    let t = PeerTable::new();
    for (ih, pids) in specs {
        for pid in *pids {
            t.upsert(mk(ih, pid, 1));
        }
    }
    t
}

/// 清掉本组会碰的全部键：两个空间的桶、游标、旧单键。
async fn wipe(c: &mut redis::aio::ConnectionManager) {
    for slot in SLOTS {
        let mut cursor = 0u64;
        loop {
            let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(cursor)
                .arg("MATCH")
                .arg(format!("{SNAP_PREFIX}{slot}:*"))
                .arg("COUNT")
                .arg(1000)
                .query_async(c)
                .await
                .unwrap_or((0, vec![]));
            if !keys.is_empty() {
                let _: Result<(), _> = c.del(&keys).await;
            }
            cursor = next;
            if cursor == 0 {
                break;
            }
        }
    }
    let _: Result<(), _> = c.del(&[CUR_KEY, LEGACY_KEY][..]).await;
}

/// 某个空间里当前有几个桶键。
async fn slot_len(c: &mut redis::aio::ConnectionManager, slot: &str) -> usize {
    let mut n = 0usize;
    let mut cursor = 0u64;
    loop {
        let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(format!("{SNAP_PREFIX}{slot}:*"))
            .arg("COUNT")
            .arg(1000)
            .query_async(c)
            .await
            .unwrap_or((0, vec![]));
        n += keys.len();
        cursor = next;
        if cursor == 0 {
            return n;
        }
    }
}

async fn cur(c: &mut redis::aio::ConnectionManager) -> String {
    c.get::<_, Option<String>>(CUR_KEY)
        .await
        .ok()
        .flatten()
        .unwrap_or_default()
}

/// 桶内 peer_id 列表（经 compact 编码再还原的 40 位 hex）
fn ids(t: &PeerTable, ih: &str) -> Vec<String> {
    let snap = t.snapshot(ih, 200, 0);
    snap.v4
        .iter()
        .map(|p| {
            p.peer_id
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>()
        })
        .collect()
}

/// 期望值走与被测侧同一条编码路径（`peer_id_bytes` 把短 hex 右对齐
/// 补零成 20 字节），免得手算 40 位 hex 出错。
fn want(pids: &[&str]) -> Vec<String> {
    let mut v: Vec<String> = pids
        .iter()
        .map(|pid| {
            crate::peers::peer_id_bytes(pid)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect()
        })
        .collect();
    v.sort_unstable();
    v
}

/// 往某个空间手工摆一个桶（模拟「写到一半」：有桶但 cur 未切）。
async fn put_raw(
    c: &mut redis::aio::ConnectionManager,
    slot: &str,
    ih: &str,
    pids: &[&str],
) {
    for pid in pids {
        let v = serde_json::to_string(&mk(ih, pid, 1)).unwrap();
        let _: Result<(), _> = c.hset(slot_key(slot, ih), pid, v).await;
    }
}

// ── 真连 Redis ────────────────────────────────────────────────────────

/// ① 基本往返 + ② 切换：第二轮内容整体换掉，恢复方读到的必须是完整的
/// 第二轮，第一轮的一个 peer 都不能残留。
#[tokio::test]
async fn roundtrip_and_switch_to_latest_complete_round() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    assert_eq!(
        lp.next_round(
            &c,
            &table(&[("aa", &["01", "02"]), ("bb", &["03"])]),
            60
        )
        .await,
        3
    );
    let r1 = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r1).await, 3);
    assert_eq!(r1.len(), 3);

    // 第二轮：aa 只剩 01，新增 cc。与首轮无重叠的集合才能钉住「不残留」
    assert_eq!(
        lp.next_round(&c, &table(&[("aa", &["01"]), ("cc", &["04"])]), 60)
            .await,
        2
    );
    let r2 = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r2).await, 2);
    assert_eq!(r2.len(), 2);
    assert_eq!(r2.counts("bb"), (0, 0), "第一轮的 bb 不该残留");
    let mut got = ids(&r2, "aa");
    got.sort_unstable();
    assert_eq!(got, want(&["01"]), "aa 桶里只能有第二轮的 01");
    assert_eq!(r2.swarms(), 2, "只恢复 aa 与 cc");

    wipe(&mut c).await;
}

/// ③ 核心保证：目标空间里摆着「写到一半」的桶、`cur` 仍指上一轮
/// ⇒ 恢复方读到的是完整的上一轮，半批桶一条都不出现。
#[tokio::test]
async fn half_written_slot_is_never_restored() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 第一轮完整落盘（cur → a）
    assert_eq!(
        lp.next_round(&c, &table(&[("aa", &["01"]), ("bb", &["02"])]), 60)
            .await,
        2
    );
    let first = cur(&mut c).await;
    assert_eq!(first, "a", "首轮从空库起应落在 a");
    let other = if first == "a" { "b" } else { "a" };

    // 第二轮写到一半崩溃：b 空间有了 2 个桶，其中 dd 是新增的，
    // 且 aa 桶的内容已与第一轮不同——但 cur 没切。
    put_raw(&mut c, other, "aa", &["01", "99"]).await;
    put_raw(&mut c, other, "dd", &["77"]).await;

    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 2, "只读到第一轮的 2 条");
    assert_eq!(r.swarms(), 2);
    assert_eq!(r.counts("dd"), (0, 0), "半批新增的桶不得出现");
    assert_eq!(ids(&r, "aa"), want(&["01"]), "半批改写的桶不得覆盖");

    // 续写完成（真正的第二轮）：cur 切过去后，半批残留被整体替换
    assert_eq!(
        lp.next_round(&c, &table(&[("aa", &["01"]), ("dd", &["77"])]), 60)
            .await,
        2
    );
    let r2 = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r2).await, 2);
    assert_eq!(r2.swarms(), 2, "aa + dd；bb 已不在当前轮");
    assert_eq!(r2.counts("bb"), (0, 0));

    wipe(&mut c).await;
}
