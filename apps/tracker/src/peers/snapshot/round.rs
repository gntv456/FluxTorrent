//! 快照循环的驱动与落点决策（2026-12-14 自 snapshot.rs 拆出，守 300 行门禁）。
//!
//! 这里只管「谁来驱动一轮、一轮写哪里、旧空间什么时候清」；
//! 「一轮怎么写、启动时怎么读」在 `write.rs` / 父模块（`read_snapshot`）。
//!
//! 旧空间的清理为什么长这样：切走后的旧空间要清（否则稳态占两份完整
//! 快照），但不能立刻清——读方（API 详情页）是「GET cur → HVALS 桶」两步，
//! 切换瞬间还握着旧 slot 值的读者会读成空桶。
//!
//! ⚠ 清理不能用后台任务做（2026-12-15 端到端实测踩坑）：tracker 进程是
//! actix runtime，`actix_web::rt::spawn` 的实现是 `tokio::task::spawn_local`
//! （`LocalSet` 单线程）。`tokio::spawn` 出来的任务在这个执行器里**不会被
//! 自动驱动**，直到有人在它的 `JoinHandle` 上 await——「2 秒后清旧空间」
//! 的清理于是拖到下一轮开头才执行，旧空间整整多占一个周期 ⇒ 稳态始终
//! 两份完整快照。协议测试是普通 `#[tokio::test]`，`tokio::spawn` 在那里
//! 能自驱，所以抓不到（现在由 `tests/actix_runtime.rs` 在同构执行器里钉）。
//!
//! 现在的做法：清理是**本轮的尾巴**，由循环在切完 `cur` 之后同步做——
//! sleep 补足宽限、清空、`next_round` 才返回。没有后台任务、不依赖执行器，
//! 也不可能落进下一轮的写入里（同一个任务里顺序执行）。

use super::{clear_slot, write_snapshot, PeerTable, GRACE_SECS, SLOTS};

/// 一轮快照的结果。
pub(crate) struct SnapshotOutcome {
    /// 落盘的 peer 数（Redis 不可用 / 本轮放弃时为 0）
    pub(crate) written: usize,
    /// 本轮切换了 `cur` 时才有：刚被切走的旧空间（调用方负责在宽限后清）
    pub(crate) cleanup: Option<&'static str>,
}

impl SnapshotOutcome {
    pub(crate) fn aborted() -> Self {
        Self {
            written: 0,
            cleanup: None,
        }
    }
}

/// 快照循环的驱动：把「写新的一轮 → 宽限 → 清旧空间」串成固定的先后顺序。
#[derive(Default)]
pub(crate) struct SnapshotLoop;

impl SnapshotLoop {
    pub(crate) fn new() -> Self {
        Self
    }

    /// 跑一轮：写新的一轮；若切换了 `cur`，等过宽限期后清掉旧空间。
    /// 返回落盘的 peer 数。
    ///
    /// 清理在本轮内完成才返回——调用方拿回控制权时 Redis 里只有一份完整
    /// 快照。`sleep` 用 `tokio::time::sleep`（纯计时，任何 runtime 都驱动）。
    pub(crate) async fn next_round(
        &mut self,
        redis: &redis::aio::ConnectionManager,
        peers: &PeerTable,
        period_secs: u64,
    ) -> usize {
        let out = write_snapshot(redis, peers, period_secs).await;
        if let Some(old) = out.cleanup {
            tokio::time::sleep(std::time::Duration::from_secs(GRACE_SECS))
                .await;
            let mut c = redis.clone();
            if let Err(e) = clear_slot(&mut c, old).await {
                tracing::warn!(
                    %e,
                    slot = old,
                    "peer 快照旧空间清理失败（TTL 兜底）"
                );
            }
        }
        out.written
    }
}

/// 一轮写入的落点决策（纯函数，便于单测失败分支）。
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RoundPlan {
    /// 本轮写哪个空间
    pub(crate) target: &'static str,
    /// 切走后要清的旧空间；`None` = 此前没有合法的 `cur`（首轮/脏值），
    /// 没有确定可清的旧空间，不清。
    pub(crate) old: Option<&'static str>,
}

/// 读 `cur` 的结果 → 本轮写哪里、之后清哪里。
///
/// **读失败返回 `None`（本轮放弃）——不能回落成空串**：空串会让 target 落到
/// a，而真实的 cur 可能正是 a ⇒ 调用方会把**正在被读者使用的空间**清空再
/// 往里写半批，恢复方与详情页眼看着数据从空逐渐填充。Redis 承载限流、每
/// 分钟数千条命令，一次超时/重连抖动完全可能，这个窗口不能留。
pub(crate) fn plan_round(cur: Result<Option<String>, ()>) -> Option<RoundPlan> {
    let cur = match cur {
        Ok(v) => v.unwrap_or_default(),
        Err(()) => return None,
    };
    let old = SLOTS.iter().copied().find(|s| *s == cur);
    // cur 缺失/脏值时落到 a：此时两个空间都不是「当前完整快照」，写哪个
    // 都行，全写完再切。
    let target = match old {
        Some(prev) => SLOTS.iter().copied().find(|s| *s != prev)?,
        None => SLOTS[0],
    };
    Some(RoundPlan { target, old })
}
