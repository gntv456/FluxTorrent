//! peer 表的 Redis 快照：分块落盘 + 启动预热恢复（2026-12-14 自 main.rs 抽出）。
//!
//! tracker 是单点，快照让重启从「全量重建」变成「增量补齐」。形态改造：
//!
//! 旧形态 = 全表深克隆 → 序列化成**一个** JSON 字符串 → `SET flux:tracker:peers`。
//! 主站实测（13 万 peer）：单值 41.9MB；80 万 peer 线性外推 ≈ 250MB/值。
//! 三个问题都随规模线性恶化：
//!   ① 进程峰值内存 = 常驻表 + 全量克隆 + JSON 串（≈ 2.3 倍常驻）；
//!   ② Redis `noeviction` + maxmemory 512mb：单值 250MB 期间旧值尚在
//!      （SET 完成前不释放）⇒ 瞬时 ~500MB，贴着上限；超限即拒写，
//!      与计费事件流（同一 Redis）抢的是同一份配额；
//!   ③ 写入期间单个 250MB 命令阻塞 Redis 主线程（本站 Redis 还承载限流，
//!      阻塞 = 全站 announce 限流降级到本地窗口）。
//!
//! 新形态 = 按 swarm 分键的 Hash：`flux:tsnap:{a|b}:{info_hash}`，field=peer_id，
//! value=Peer JSON。逐桶克隆 → 攒批 HSET → 立即释放，峰值 = 一批；
//! 主站规模（23k 桶 / 13.8 万 peer）实测一轮 ≈ 0.5s、Redis 占 60MB
//! （`tests/snapshot_cost.rs`）。
//!
//! 双空间交替：写入方总是写「非当前」空间，全部写完才把 `flux:tsnap:cur`
//! 指过去。恢复方只读 `cur` 指向的空间——它要么是上一轮的完整快照，
//! 要么（首轮）为空，永远不会读到写了一半的一批。
//!
//! ⚠ 前提：**单写入方**。「非当前空间是草稿、`cur` 指向的是成品」这个
//! 不变量只在只有一个快照循环时成立——两个 tracker 同写一个 Redis 时，
//! 一方的「清空目标空间」会删掉另一方刚写进同一空间的成品，读者可能
//! 短暂读到 `cur` 指向的空空间。现有部署满足此前提：tracker 的容器名固定
//! （compose 里 `container_name`），发版时新旧容器不会并存；要跑多副本
//! 必须走外部模式（`FLUX_TRACKER_PEER_STORE=redis`，那个模式下快照循环
//! 不启动）。
//!
//! 写入前**先清空目标空间**：它留着上上次那一轮的内容，HSET 只增补/覆盖
//! field、够不着本轮已消失的 swarm（协议测试实测「上上次 ∪ 本轮」）。
//! 清空与写入之间不原子没关系——目标空间在被 `cur` 指过去之前对恢复方
//! 不可见，这正是双空间的意义。
//!
//! 切走后的旧空间要清（否则稳态占两份完整快照），但**不能立刻清**：读方
//! （API 详情页）是「GET cur → HVALS 桶」两步，切换瞬间还握着旧 slot 值
//! 的读者会读成空桶。所以清理是「本轮的尾巴」：写入方只报出被切走的空间，
//! [`SnapshotLoop::next_round`] 在切完 `cur` 之后等过宽限期、**同步**清掉，
//! 才返回。不靠后台任务（actix runtime 里 `tokio::spawn` 不被驱动，见
//! `round.rs` 模块注释），时序被强制成
//! 「切 cur → 宽限 → 清理完成 → 下一轮开始」。
//!
//! 旧单键 `flux:tracker:peers` 仍兼容读取：升级窗口内旧快照还在 Redis 里，
//! 新格式的第一轮尚未写出，不能让这次重启丢预热。

use redis::AsyncCommands;

use super::PeerTable;
use crate::peers::Peer;

/// 分块快照键前缀（`{PREFIX}{slot}:{info_hash}`）
const SNAP_PREFIX: &str = "flux:tsnap:";
/// 当前完整快照所在空间（值 = "a" 或 "b"）
const CUR_KEY: &str = "flux:tsnap:cur";
/// 旧形态单键（只读兼容）
const LEGACY_KEY: &str = "flux:tracker:peers";
/// 快照保留时长：tracker 长时间下线后旧快照不再有效（与旧单键同值）
const SNAP_TTL_SECS: u64 = 1800;
/// 两个交替空间
const SLOTS: [&str; 2] = ["a", "b"];
/// 切换 `cur` 之后、清旧空间之前的宽限：读方一次请求远小于这个数，
/// 还握着旧 slot 值的读者此时必然已经返回。
const GRACE_SECS: u64 = 2;

fn slot_key(slot: &str, info_hash: &str) -> String {
    format!("{SNAP_PREFIX}{slot}:{info_hash}")
}

/// 清空一个空间下的全部桶（SCAN + 批量 `UNLINK`，不用 KEYS：同库还有
/// 限流键、合并窗键，KEYS 是 O(全库) 阻塞）。
///
/// `UNLINK` 而非 `DEL`：只摘键名、内存交给后台线程回收，不占主线程。
/// 实测它对本函数的耗时没有可见影响（主站规模清 23k 桶：`DEL` 与
/// `UNLINK` 都是几十毫秒，一轮 0.5s 里不占大头），留着只是因为「不让
/// 释放内存的工作挡住 announce 限流」这个方向本身是对的。
async fn clear_slot(
    c: &mut redis::aio::ConnectionManager,
    slot: &str,
) -> Result<(), redis::RedisError> {
    let pattern = format!("{SNAP_PREFIX}{slot}:*");
    let mut cursor = 0u64;
    loop {
        let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(1000)
            .query_async(c)
            .await?;
        if !keys.is_empty() {
            let _: () = redis::cmd("UNLINK").arg(&keys).query_async(c).await?;
        }
        cursor = next;
        if cursor == 0 {
            break;
        }
    }
    Ok(())
}

/// 快照循环的驱动与落点决策（`SnapshotLoop` / `RoundPlan` / `plan_round` /
/// `SnapshotOutcome`）。再导出，调用方写
/// `peers::snapshot::SnapshotLoop` 即可。
mod round;
/// 写入侧（`write_snapshot` 与攒批发送）。
mod write;
pub(crate) use round::*;
pub(crate) use write::write_snapshot;

/// 一条 pipeline 里最多塞多少个桶的 HVALS。500 个桶 × 平均 6 个 peer ×
/// ~300B ≈ 1MB 回复，一次往返拿得下；再大单次回复就开始占 Redis 输出
/// 缓冲。23k 个 swarm ⇒ 46 次往返（逐桶串行是 23,000 次）。
const READ_BATCH: usize = 500;

/// 启动预热：读快照恢复 peer 表。返回落表条数。
///
/// 先读分块快照（`cur` 空间下的全部桶）；`cur` 不存在/读失败才回退旧单键。
/// 恢复失败只记日志，绝不影响服务。
///
/// `cur` 存在且读成功时**即使 0 条也直接返回**：空快照是合法快照（重启时
/// 确实没有 peer）。若此时回退旧单键，会把升级前那份早已过期的快照恢复
/// 进来——它们全部超时、会被 `restore_batch` 丢掉，但那是一整次白读
/// 40MB+ 的 JSON 解析。
///
/// 调用方把它放在**后台**跑（2026-12-15，见 main.rs）：端口不等它监听，
/// 恢复期间的 announce 照常服务，并发安全由 `PeerTable::restore_one`
/// 保证（不覆盖已在表的记录）。
pub(crate) async fn read_snapshot(
    redis: &redis::aio::ConnectionManager,
    peers: &PeerTable,
) -> usize {
    let mut c = redis.clone();
    let cur: Option<String> =
        c.get::<_, Option<String>>(CUR_KEY).await.ok().flatten();
    if let Some(slot) = cur.filter(|s| SLOTS.contains(&s.as_str())) {
        match read_slot(peers, &mut c, &slot).await {
            Ok(n) => return n,
            Err(e) => tracing::warn!(%e, "分块快照读取失败，回退旧单键"),
        }
    }
    // 旧单键（升级窗口兼容）
    let raw: Option<String> =
        c.get::<_, Option<String>>(LEGACY_KEY).await.unwrap_or(None);
    let Some(raw) = raw else {
        return 0;
    };
    match serde_json::from_str::<Vec<(String, Vec<Peer>)>>(&raw) {
        Ok(snap) => peers.restore(snap),
        Err(e) => {
            tracing::warn!(%e, "peer snapshot parse failed, skip warm restore");
            0
        }
    }
}

/// 读一个空间下的全部桶。用 SCAN 而非 KEYS：恢复期 Redis 里还有限流键、
/// 合并窗键（主站各 5 万个），KEYS 是 O(全库) 阻塞。
///
/// 桶按 [`READ_BATCH`] 个一组走 pipeline。逐桶串行 `HVALS` 在主站规模
/// （23k 桶）实测 9.5s——比旧单键形态（1 次 GET + 解析 37MB，2.0s）还慢
/// 4.7 倍；分批 pipeline 后降到同一量级（release：375ms vs 旧 218ms）。
/// 实测值见 `tests/snapshot_cost.rs`。
async fn read_slot(
    peers_table: &PeerTable,
    c: &mut redis::aio::ConnectionManager,
    slot: &str,
) -> Result<usize, redis::RedisError> {
    let pattern = format!("{SNAP_PREFIX}{slot}:*");
    let mut n = 0usize;
    let mut cursor = 0u64;
    loop {
        let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(&pattern)
            .arg("COUNT")
            .arg(READ_BATCH)
            .query_async(c)
            .await?;
        for chunk in keys.chunks(READ_BATCH) {
            let mut pipe = redis::pipe();
            for key in chunk {
                // 不能 `.ignore()`：被忽略的命令在结果里会被过滤掉
                // （redis-rs `make_pipeline_results`），这里要的是值本身。
                pipe.hvals(key);
            }
            // 与写入侧同一个失败语义：任一条命令被拒整条 pipeline 返回
            // Err ⇒ 调用方回退旧单键，不会拿着半份快照落表。
            let rows: Vec<Vec<String>> = pipe.query_async(c).await?;
            debug_assert_eq!(
                rows.len(),
                chunk.len(),
                "pipeline 逐命令返回，条数必须对齐"
            );
            for vals in rows {
                // 值是本进程写的 JSON，保证 UTF-8；单条解析失败只丢该 peer
                let peers: Vec<Peer> = vals
                    .iter()
                    .filter_map(|v| serde_json::from_str(v).ok())
                    .collect();
                n += peers_table.restore_batch(peers);
            }
        }
        cursor = next;
        if cursor == 0 {
            break;
        }
    }
    Ok(n)
}

#[cfg(test)]
mod tests;
