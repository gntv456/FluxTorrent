//! Redis 内存打满（`maxmemory` + `noeviction`）时的快照行为。
//!
//! 这是生产真会发生的故障：compose 里 Redis 就是 `maxmemory 512mb` +
//! `noeviction`——打满后所有写命令返回 OOM。快照绝不能在那种时候把
//! 状态搞坏。要钉的三件事：
//!   ① 整轮有失败 ⇒ `cur` **不切**（半批快照永远不该被恢复方看到）；
//!   ② 旧轮的桶**完好无损**（写失败只是没写进去，不会破坏已有的）；
//!   ③ Redis 恢复可用后，下一轮照常写完整、照常切换——故障是瞬态的。
//!
//! 需要一个内存上限极小的独占 Redis：`TEST_REDIS_OOM_URL` 未设则跳过。
//!   docker run -d --name tiny --network flux-r3-net redis:7-alpine \
//!     redis-server --requirepass r3pw --maxmemory 2mb \
//!     --maxmemory-policy noeviction
//!   TEST_REDIS_OOM_URL=redis://:r3pw@tiny:6379

use super::super::write::{fits, write_slot};
use super::*;

async fn conn_oom() -> Option<redis::aio::ConnectionManager> {
    let url = std::env::var("TEST_REDIS_OOM_URL").ok()?;
    redis::Client::open(url)
        .ok()?
        .get_connection_manager()
        .await
        .ok()
}

/// 写进去必然超出 2MB 的表：每个 peer 的 JSON 约 300B，8000 个 ≈ 2.4MB。
fn big_table() -> PeerTable {
    let t = PeerTable::new();
    for s in 0..800usize {
        for i in 0..10 {
            t.upsert(mk(&format!("{s:040x}"), &format!("{i:040x}"), 1));
        }
    }
    t
}

fn small_table() -> PeerTable {
    table(&[("aa", &["01"]), ("bb", &["02"])])
}

fn other_small_table() -> PeerTable {
    table(&[("cc", &["03"])])
}

#[tokio::test]
async fn oom_mid_round_keeps_previous_snapshot_intact() {
    let _g = lock_serial().await;
    let Some(mut c) = conn_oom().await else {
        eprintln!("TEST_REDIS_OOM_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 第一轮：小表，写得进去
    assert_eq!(lp.next_round(&c, &small_table(), 60).await, 2);
    let good_slot = cur(&mut c).await;
    assert_eq!(slot_len(&mut c, &good_slot).await, 2);

    // 第二轮：表大到写不下 ⇒ Redis 中途开始拒写。实测 2MB 上限下写了
    // 156 个桶后开始 OOM；攒批按批计失败，4 批无一完整成功 ⇒ 落盘 0。
    //
    // 直接调 `write_slot` 绕过内存预估：`big_table` 在 2mb 上会被
    // `fits` 在写之前就拒绝（见下一个用例），这里要的是**预估放行后、
    // 写入途中才被拒**那条兜底路径——闸放行后 Redis 被别的东西挤满
    // （流积压突增）就是这个形态。这一轮失败 ⇒ 不切 cur ⇒ `cleanup`
    // 为 None ⇒ 没有清理任务需要有人等。
    let plan = plan_round(Ok(Some(good_slot.clone()))).unwrap();
    let out = write_slot(&mut c, &big_table(), plan, 1800).await;
    let n = out.written;
    assert!(out.cleanup.is_none(), "失败的一轮不得报出待清理的旧空间");
    eprintln!("OOM 轮：落盘 {n} 个 peer（整表 8000 个）");
    assert!(
        n < 8000,
        "前置：这一轮确实撞上了 OOM（落盘 {n}）；没撞上说明注入失败"
    );
    // 半批桶确实留在了目标空间里（写失败的批不算，但同一批里先于 OOM
    // 写进去的桶已经落盘）——它们对读者不可见，靠的就是 cur 不切。
    let target = if good_slot == "a" { "b" } else { "a" };
    assert!(
        slot_len(&mut c, target).await > 0,
        "前置：目标空间里确实有半批残留"
    );

    // ① cur 没有被切走：仍在第一轮的空间——**目标空间里有半批残留的
    // 情况下**不切，这才是「半批永不被读到」的真实验证
    assert_eq!(cur(&mut c).await, good_slot, "有失败的一轮不得切换 cur");
    // ② 旧轮完好：恢复方读到的仍是完整的第一轮
    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 2, "旧轮必须完好可读");
    assert_eq!(r.counts("aa"), (1, 0));
    assert_eq!(r.counts("bb"), (1, 0));

    // ③ 故障是瞬态的：把半批垃圾清掉、腾出空间后，下一轮照常完成并切换
    let half = if good_slot == "a" { "b" } else { "a" };
    wipe(&mut c).await;
    assert_eq!(slot_len(&mut c, half).await, 0, "前置：半批已清走");
    // 重写第一轮（wipe 把它也清了），再换一张写得下、内容不同的表
    assert_eq!(lp.next_round(&c, &small_table(), 60).await, 2);
    assert_eq!(lp.next_round(&c, &other_small_table(), 60).await, 1);
    let now = cur(&mut c).await;
    assert_ne!(now, "", "恢复可用后 cur 应回到正常切换");
    let r2 = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r2).await, 1);
    assert_eq!(r2.counts("cc"), (1, 0));

    wipe(&mut c).await;
}

/// 五轮复查抓到的缺陷：双空间共存时峰值 = 两份完整快照。80 万 peer 在
/// compose 的 512mb 上写不下 ⇒ 不做闸的话目标空间写到一半 OOM，连同库
/// 的 `SET`/`XADD`/`INCR` 一起被拒。闸必须在**写之前**就拒绝。
///
/// 这里不灌 80 万（太慢），也不改实例上限：tiny 实例本来就是 2mb，
/// `big_table` 8000 peer × 480B ≈ 3.7MB 再加 64MB 余量，远超 2mb ⇒ 必拒。
/// `fits` 看的是 INFO 报的数字，与上限是怎么来的无关。
#[tokio::test]
async fn oversized_round_is_refused_before_writing_anything() {
    let _g = lock_serial().await;
    let Some(mut c) = conn_oom().await else {
        eprintln!("TEST_REDIS_OOM_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 第一轮：小表写得下，成为「上一份完整快照」
    assert_eq!(lp.next_round(&c, &small_table(), 60).await, 2);
    let good = cur(&mut c).await;
    assert_eq!(slot_len(&mut c, &good).await, 2);

    // 把上限压到「当前 used + big_table 一份 + 64MB 余量」之下。
    // big_table 8000 peer × 480B ≈ 3.7MB，加 64MB 余量远超 2mb ⇒ 必拒。
    let before = used_memory(&mut c).await;
    assert!(
        fits(Some(before), Some(2 * 1024 * 1024), 8000) == Some(false),
        "前置：fits 必须判定装不下（used={before}）"
    );

    // 第二轮：大表 ⇒ 整轮不写。返回 0，目标空间**一个桶都没有**（没有
    // 半批残留——闸在 clear_slot/写入之前），cur 不动，旧份完好。
    let target = if good == "a" { "b" } else { "a" };
    let n = lp.next_round(&c, &big_table(), 60).await;
    assert_eq!(n, 0, "装不下的一轮必须整轮不写");
    assert_eq!(cur(&mut c).await, good, "cur 不得切换");
    assert_eq!(
        slot_len(&mut c, target).await,
        0,
        "装不下的一轮不得在目标空间留下任何桶"
    );
    assert_eq!(slot_len(&mut c, &good).await, 2, "旧份必须完好");
    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 2);
    // 同库的普通写命令仍然可用——这正是闸要保住的东西
    let mut w = c.clone();
    let _: Result<(), _> =
        redis::AsyncCommands::set(&mut w, "probe:r5", 1i64).await;
    let got: Option<i64> =
        redis::AsyncCommands::get(&mut w, "probe:r5").await.ok();
    assert_eq!(got, Some(1), "闸生效时 Redis 仍必须能接受普通写命令");

    // 上限恢复后照常写完整、照常切换（故障是瞬态的）
    assert_eq!(lp.next_round(&c, &other_small_table(), 60).await, 1);
    assert_ne!(cur(&mut c).await, "");
    let r2 = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r2).await, 1);
    assert_eq!(r2.counts("cc"), (1, 0));

    wipe(&mut c).await;
}

/// `INFO memory` 里的 `used_memory`（字节）。
async fn used_memory(c: &mut redis::aio::ConnectionManager) -> u64 {
    let info: String = redis::cmd("INFO")
        .arg("memory")
        .query_async(c)
        .await
        .unwrap();
    info.lines()
        .find(|ln| ln.starts_with("used_memory:"))
        .and_then(|ln| {
            ln.split_once(':').map(|(_, v)| v.trim().parse().unwrap())
        })
        .unwrap()
}
