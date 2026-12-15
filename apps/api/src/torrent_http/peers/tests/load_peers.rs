//! `load_peers` 取数路径的真连 Redis 测试（2026-12-14 快照分块化）。
//!
//! `TEST_REDIS_URL` 未设置则整组跳过（CI 无 Redis，不该因此变红）。
//!
//! ⚠ 只能对**独占的临时 Redis** 跑（`docker run --rm -p 16379:6379 redis:7-alpine`
//! 后设 `TEST_REDIS_URL=redis://host.docker.internal:16379`）：被测函数用的是
//! 生产键名（`flux:tsnap:*` / `flux:tracker:peers`），清理步骤会 DEL 它们——
//! 对着共享库跑等于删掉线上快照。
//!
//! 钉的是 2026-12-14 的那个缺口：tracker 改写分块快照后，本端点若仍只读
//! 旧单键，发版 30 分钟后旧键过期，详情页 peer 面板就会整体变空。

/// 被测项与键名常量都在祖父模块 `peers` 里（`tests` 只是它们的外置容器）。
use super::super::{
    load_from_swarm_hash, load_peers, SNAPSHOT_KEY, TSNAP_CUR_KEY, TSNAP_PREFIX,
};

use std::sync::{Arc, OnceLock};
use tokio::sync::{Mutex, OwnedMutexGuard};

static SERIAL: OnceLock<Arc<Mutex<()>>> = OnceLock::new();

/// 全程持有到用例结束：各用例共用生产键名，并行会互相 wipe。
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

async fn wipe(c: &mut redis::aio::ConnectionManager) {
    use redis::AsyncCommands;
    let mut cursor = 0u64;
    loop {
        let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg("flux:tsnap:*")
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
    let _: Result<(), _> = c.del(TSNAP_CUR_KEY).await;
    let _: Result<(), _> = c.del(SNAPSHOT_KEY).await;
}

/// 与 tracker `Peer` 序列化同形的 peer 值。
fn peer_json(ih: &str, pid: &str, uid: i64, left: i64) -> String {
    serde_json::json!({
        "key": {"info_hash": ih, "peer_id": pid},
        "v4": {"ip": "10.0.0.1", "port": 6881},
        "v6": null,
        "uploaded": 0, "downloaded": 0, "left": left,
        "last_seen": "2026-12-14T08:00:00Z",
        "user_id": uid, "connectable": -1,
    })
    .to_string()
}

async fn put(c: &mut redis::aio::ConnectionManager, slot: &str, ih: &str) {
    use redis::AsyncCommands;
    let key = format!("{TSNAP_PREFIX}{slot}:{ih}");
    let _: Result<(), _> =
        c.hset(&key, "p01", peer_json(ih, "p01", 1, 0)).await;
    let _: Result<(), _> =
        c.hset(&key, "p02", peer_json(ih, "p02", 2, 500)).await;
}

/// ① 分块快照：只读 `cur` 指向的空间里本种子的那一个桶。
/// 半批空间（cur 未指向）的同名桶不得混入。
#[tokio::test]
async fn chunked_snapshot_reads_only_the_current_slot() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    use redis::AsyncCommands;
    put(&mut c, "a", "aaaa").await;
    put(&mut c, "b", "aaaa").await; // 写到一半的空间：cur 未指向
    let _: Result<(), _> = c
        .hset(
            format!("{TSNAP_PREFIX}b:aaaa"),
            "p99",
            peer_json("aaaa", "p99", 9, 0),
        )
        .await;
    let _: Result<(), _> = c.set(TSNAP_CUR_KEY, "a").await;

    let (available, peers) = load_peers(&mut c, "aaaa", None).await;
    assert!(available, "cur 在 = 数据源在");
    let mut ids: Vec<&str> =
        peers.iter().map(|p| p.key.peer_id.as_str()).collect();
    ids.sort_unstable();
    assert_eq!(ids, vec!["p01", "p02"], "只读 a 空间；b 的 p99 不得出现");
    assert_eq!(peers[0].endpoint(), ("10.0.0.1", 6881));

    // 这个种子确实没人：桶不存在 ⇒ available 仍为 true、列表为空
    let (available, peers) = load_peers(&mut c, "zzzz", None).await;
    assert!(available, "桶为空不等于 tracker 挂了");
    assert!(peers.is_empty());

    wipe(&mut c).await;
}

/// ② 双口径：库内规范化 hash 与 announce 原始 hash 不同时各查一个桶，
/// 同一 peer_id 出现两遍只留一条；两者相同时不重复查。
#[tokio::test]
async fn dual_hash_reads_both_buckets_and_dedups() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    use redis::AsyncCommands;
    put(&mut c, "a", "norm").await;
    let raw_key = format!("{TSNAP_PREFIX}a:raw0");
    // 原始 hash 桶里：p01 与规范化桶重复（多口径命中），p07 是独有的
    let _: Result<(), _> = c
        .hset(&raw_key, "p01", peer_json("raw0", "p01", 1, 0))
        .await;
    let _: Result<(), _> = c
        .hset(&raw_key, "p07", peer_json("raw0", "p07", 7, 0))
        .await;
    let _: Result<(), _> = c.set(TSNAP_CUR_KEY, "a").await;

    let (_, peers) = load_peers(&mut c, "norm", Some("raw0")).await;
    let mut ids: Vec<&str> =
        peers.iter().map(|p| p.key.peer_id.as_str()).collect();
    ids.sort_unstable();
    assert_eq!(ids, vec!["p01", "p02", "p07"], "并集去重：p01 只留一条");

    // 两口径相同：只查一次，结果不变
    let (_, same) = load_peers(&mut c, "norm", Some("norm")).await;
    assert_eq!(same.len(), 2);

    wipe(&mut c).await;
}

/// ③ 升级窗口：没有分块快照（`cur` 不在）时回退旧单键整表；
/// `cur` 是脏值（不是 a/b）时同样回退，不把面板读空。
#[tokio::test]
async fn falls_back_to_legacy_key_when_chunked_absent_or_dirty() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    use redis::AsyncCommands;
    let legacy = serde_json::json!([[
        "aaaa",
        [
            serde_json::from_str::<serde_json::Value>(&peer_json(
                "aaaa", "p01", 1, 0
            ))
            .unwrap(),
            serde_json::from_str::<serde_json::Value>(&peer_json(
                "aaaa", "p02", 2, 0
            ))
            .unwrap()
        ]
    ]])
    .to_string();
    let _: Result<(), _> = c.set(SNAPSHOT_KEY, legacy).await;

    // cur 不存在
    let (available, peers) = load_peers(&mut c, "aaaa", None).await;
    assert!(available, "旧单键在 = 数据源在");
    assert_eq!(peers.len(), 2);

    // cur 是脏值
    let _: Result<(), _> = c.set(TSNAP_CUR_KEY, "garbage").await;
    let (available, peers) = load_peers(&mut c, "aaaa", None).await;
    assert!(available, "脏 cur 不得让面板读空");
    assert_eq!(peers.len(), 2);

    // 两者皆无：如实报 unavailable（前端据此区分「tracker 挂了」与「真没人」）
    wipe(&mut c).await;
    let (available, peers) = load_peers(&mut c, "aaaa", None).await;
    assert!(!available);
    assert!(peers.is_empty());
}

/// ④ 读桶失败 ≠ 没人：`cur` 在、但桶读不出来（这里用「同名键是 String
/// 类型」制造真实的 WRONGTYPE 错误——与线上 Redis 超时/重连同属读失败）
/// ⇒ 必须报 `available = false`，不能返回「0 人在线」。
/// 伪装成「真没人」的后果：详情页把一个有几百人做种的种子显示成空的。
#[tokio::test]
async fn bucket_read_failure_reports_unavailable_not_empty() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未set，跳过");
        return;
    };
    wipe(&mut c).await;
    use redis::AsyncCommands;
    let _: Result<(), _> = c.set(TSNAP_CUR_KEY, "a").await;
    // 本种子的桶位置被一个 String 占着 ⇒ HVALS 报 WRONGTYPE
    let _: Result<(), _> =
        c.set(format!("{TSNAP_PREFIX}a:wt"), "not-a-hash").await;

    let (available, peers) = load_peers(&mut c, "wt", None).await;
    assert!(
        !available,
        "读桶失败必须报 unavailable，不能伪装成「当前没人」"
    );
    assert!(peers.is_empty());

    // 双口径的第二个桶读失败：同样整体报 unavailable（半份列表不如下线提示）
    let _: Result<(), _> = c.set(format!("{TSNAP_PREFIX}a:wt2"), "x").await;
    put(&mut c, "a", "okhash").await;
    let (available, _) = load_peers(&mut c, "okhash", Some("wt2")).await;
    assert!(!available, "第二个口径读失败同样报 unavailable");

    wipe(&mut c).await;
}

/// ⑤ 外部模式（`FLUX_TRACKER_PEER_STORE=redis`）的取数 `flux:swarm:{hash}`。
/// 直接测取数函数、不碰进程级环境变量（那会波及同进程的其它用例）。
///
/// 核心：`EXISTS` 成功而 `HGETALL` 失败时必须报 unavailable——把后者
/// 当成「空」会返回 `(true, [])`，即「这个种子当前没人」的伪装，和分块
/// 分支是同一个坑（第 1 轮复查只修了那边）。
#[tokio::test]
async fn external_store_read_failure_reports_unavailable() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    use redis::AsyncCommands;
    let good = "flux:swarm:aaaa";
    let bad = "flux:swarm:bbbb";
    let _: Result<(), _> = c.del(&[good, bad][..]).await;

    // 正常：Hash 在、有 peer
    let _: Result<(), _> =
        c.hset(good, "p01", peer_json("aaaa", "p01", 1, 0)).await;
    let (available, peers) = load_from_swarm_hash(&mut c, good).await;
    assert!(available);
    assert_eq!(peers.len(), 1);

    // 键不在：数据源不存在 ⇒ unavailable（这个种子没有 swarm 键）
    let (available, peers) =
        load_from_swarm_hash(&mut c, "flux:swarm:none").await;
    assert!(!available, "键不存在 = 数据源不在");
    assert!(peers.is_empty());

    // 键在、但不是 Hash（String 占位）⇒ EXISTS=1 而 HGETALL 报 WRONGTYPE。
    // 这是「第一条命令成功、第二条失败」的真实形态。
    let _: Result<(), _> = c.set(bad, "not-a-hash").await;
    let (available, peers) = load_from_swarm_hash(&mut c, bad).await;
    assert!(
        !available,
        "EXISTS 成功而 HGETALL 失败时不得伪装成「当前没人」"
    );
    assert!(peers.is_empty());
    // （「键在但是空 Hash」造不出来：Redis 删掉最后一个 field 后键即消失，
    // 与「不存在」同态——上面第二条已覆盖。）

    let _: Result<(), _> = c.del(&[good, bad][..]).await;
    wipe(&mut c).await;
}
