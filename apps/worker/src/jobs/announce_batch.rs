//! announce 一批条目的处理（2026-12-14 自 announce_main.rs 抽出）。
//!
//! 主批次与遗孤回收批次此前是两段逐字重复的「spawn → join → 累积
//! touched → ACK」；消费循环改为多批连拉后会出现第三个调用点，故收拢
//! 到这里。语义与原实现逐条一致：
//!   · 有界并发（信号量 = `ANNOUNCE_CONCURRENCY`），许可覆盖整条事件的
//!     全部 DB 往返；
//!   · 空 payload 进死信并 ACK；
//!   · 处理失败**不 ACK**，留 PEL 等下一轮重试（连续 6 次由
//!     `handle_entry` 转死信）。

use std::collections::BTreeSet;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use sqlx::PgPool;

use super::announce_handle::handle_entry;
use super::announce_main::ANNOUNCE_CONCURRENCY;
use super::group::ANNOUNCE_GROUP;

/// 一次 `consume_announce` 调用跨批累积的账：ACK 条数 + 待点刷对象。
#[derive(Default)]
pub(crate) struct BatchAcc {
    pub(crate) applied: u64,
    pub(crate) touched_users: BTreeSet<i64>,
    pub(crate) touched_torrents: BTreeSet<i64>,
}

impl BatchAcc {
    /// 登记一条处理结果。返回 true = 可以 ACK。
    fn record(
        &mut self,
        r: anyhow::Result<(bool, Option<i64>, Option<i64>)>,
        id: &str,
    ) -> bool {
        match r {
            Ok((ack, u, t)) => {
                if let Some(u) = u {
                    self.touched_users.insert(u);
                }
                if let Some(t) = t {
                    self.touched_torrents.insert(t);
                }
                ack
            }
            Err(e) => {
                // 不 ACK：留 PEL 等下一轮重试
                tracing::error!(?e, id, "事件处理失败，留 PEL");
                false
            }
        }
    }
}

/// 并发 semaphore（每实例一个，跨批共用：在途事务上限按实例计，不按批）。
pub(crate) fn new_semaphore() -> Arc<tokio::sync::Semaphore> {
    Arc::new(tokio::sync::Semaphore::new(ANNOUNCE_CONCURRENCY))
}

/// 幂等键表清理（0285）：重投/回收窗口最长 12 分钟，留 3 天已极宽。
///
/// ⚀ 必须全局闸 + 节流（2026-12-14 主站实测）：这条 DELETE 此前内联在
/// `consume_announce` 里，三个 worker 实例每分钟各跑一次 = **180 次/小时**。
/// 它每次都要扫完 `announce_seen_default` 的整个主键索引去找那几百行过期键
/// ——default 分区里有 752 万行（12-07~12-13 那几天日分区没建出来，数据全落
/// 进了 default），单次均值 636ms、最大 7.6s、约 4.7 万个缓冲页。而实际
/// 满足条件的只有 517 行：几乎全是无效扫描。
///
/// 现改为：① 进程内 10 分钟最小间隔（清理本身不急，留 3 天）；
/// ② 事务级咨询锁 try-lock，抢不到就让出（与 `flush_user_snapshots` 同纪律：
/// 多实例同一时刻只有一个在清，不排队、不阻塞消费 tick）。节流是**按实例**
/// 的，锁只防并发不防错峰：N 个实例稳态 ≈ 6N 次/小时（三实例 = 18），
/// 180 → 18。锁随事务结束自动释放，实例崩溃不留残锁。
pub(crate) async fn purge_seen_if_due(db: &PgPool) {
    if !purge_due(now_secs(), LAST_PURGE_AT.load(Ordering::Relaxed)) {
        return;
    }
    let mut tx = match db.begin().await {
        Ok(t) => t,
        Err(e) => {
            tracing::warn!(?e, "announce_seen 清理开事务失败（下轮再试）");
            return;
        }
    };
    let locked: bool = match sqlx::query_scalar(
        "SELECT pg_try_advisory_xact_lock(hashtext($1))",
    )
    .bind(PURGE_LOCK)
    .fetch_one(&mut *tx)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!(?e, "announce_seen 清理取锁失败（下轮再试）");
            return;
        }
    };
    if !locked {
        // 他实例在清或刚清过：本轮让出。未提交的事务 drop 时自动 ROLLBACK。
        return;
    }
    let purged = match sqlx::query(
        "DELETE FROM announce_seen WHERE seen_at < now() - interval '3 days'",
    )
    .execute(&mut *tx)
    .await
    .map(|r| r.rows_affected())
    {
        Ok(n) => n,
        Err(e) => {
            tracing::warn!(?e, "announce_seen 清理失败（下轮再试）");
            return;
        }
    };
    if let Err(e) = tx.commit().await {
        tracing::warn!(?e, "announce_seen 清理提交失败（下轮再试）");
        return;
    }
    // 只有成功提交才推进节流游标：失败/让出都不记，下一次 tick 还会再试
    LAST_PURGE_AT.store(now_secs(), Ordering::Relaxed);
    if purged > 20_000 {
        tracing::info!(n = purged, "announce_seen 批量清理");
    }
}

/// 清理锁名（与 `locks.rs` 的 job 锁共用 `hashtext` 取键方式；键文本不同）
const PURGE_LOCK: &str = "announce:seen_purge";
/// 两次清理之间的最小间隔（秒）。留 3 天本就极宽，10 分钟绰绰有余。
const PURGE_MIN_INTERVAL_SECS: i64 = 600;
static LAST_PURGE_AT: std::sync::atomic::AtomicI64 =
    std::sync::atomic::AtomicI64::new(0);

fn now_secs() -> i64 {
    chrono::Utc::now().timestamp()
}

/// 节流判定：距上次成功清理满 `PURGE_MIN_INTERVAL_SECS` 才到期。
/// `last <= 0`（进程刚起、从没清过）视为到期——重启后第一轮就清一次。
#[inline]
pub(crate) fn purge_due(now: i64, last: i64) -> bool {
    last <= 0 || now - last >= PURGE_MIN_INTERVAL_SECS
}

/// 拉取循环在本批处理完之后该不该再拉一批。
///
/// 三个输入，任一成立就停：
///   · 本批**不满**（`got < batch`）⇒ 流已排空，再拉只会空转；
///   · 本批 **0 条** ⇒ 没有积压；
///   · 时间预算已用尽 ⇒ 必须把 tick 让给同分支的其余任务
///     （consume_agent_blocks / consume_xreport / reg_60s / bank_daily_gate）。
/// 只有「本批拉满 且 还在预算内」才续拉。
#[inline]
pub(crate) fn should_continue(
    got: usize,
    batch: usize,
    over_budget: bool,
) -> bool {
    got > 0 && got >= batch && !over_budget
}

/// 遗孤回收批该不该在本 tick 跑。
///
/// 回收批最多也是一整批 `batch` 条、走同样的并发。拉取循环若已把预算
/// 用满，这里再处理一批 = 单 tick 最坏「预算 + 一整批」，`DRAIN_BUDGET`
/// 注释里写的「留 40s 给同分支其余任务」就不成立了。预算已尽则本轮跳过：
/// 遗孤不会丢——XAUTOCLAIM 每轮从 0-0 起扫，下个 tick 照样认领。
#[inline]
pub(crate) fn should_reclaim(over_budget: bool) -> bool {
    !over_budget
}

/// 处理一批条目：并发执行、累积账、逐条 ACK。返回本批 ACK 条数。
pub(crate) async fn process_batch(
    db: &PgPool,
    redis: &mut redis::aio::ConnectionManager,
    entries: Vec<(String, String)>,
    seed_cap: i64,
    sem: &Arc<tokio::sync::Semaphore>,
    acc: &mut BatchAcc,
) -> u64 {
    let before = acc.applied;
    let mut tasks = tokio::task::JoinSet::new();
    for (id, payload) in entries {
        if payload.is_empty() {
            ANNOUNCE_GROUP
                .dlq_push_with(redis, &format!("{id}\t(no payload)"))
                .await;
            ANNOUNCE_GROUP.ack(redis, &id).await;
            acc.applied += 1;
            continue;
        }
        let db2 = db.clone();
        let mut r2 = redis.clone();
        let sid = id;
        let sem2 = sem.clone();
        tasks.spawn(async move {
            // 许可在事件处理期间持有（含全部 DB 往返），确保在途事务数
            // 不超上限——否则池会被瞬间抽干，队后面的任务全部超时。
            //
            // 不能 `.ok()`：那会允许「没拿到许可也照常处理」= 并发闸静默
            // 失效，正是上面注释里那两次事故的形态。`acquire()` 只在信号量
            // 被关闭时才返回 Err（本项目从不关闭），真发生了就是编程错误：
            // 让这个任务 panic（`join_next` 接住并记日志，事件留 PEL 下轮
            // 重试），也不能放一条无许可的事务进池。
            let _permit =
                sem2.acquire().await.expect("announce 并发信号量不应被关闭");
            let r = handle_entry(&db2, &mut r2, &sid, &payload, seed_cap).await;
            (sid, r)
        });
    }
    while let Some(res) = tasks.join_next().await {
        let (id, r) = match res {
            Ok(v) => v,
            Err(e) => {
                tracing::error!(?e, "announce 处理任务异常");
                continue;
            }
        };
        if acc.record(r, &id) {
            ANNOUNCE_GROUP.ack(redis, &id).await;
            acc.applied += 1;
        }
    }
    acc.applied - before
}

#[cfg(test)]
mod tests {
    use super::{
        purge_due, should_continue, should_reclaim,
        PURGE_MIN_INTERVAL_SECS as M,
    };

    const BATCH: usize = 5000;

    #[test]
    fn full_batch_within_budget_continues() {
        assert!(should_continue(BATCH, BATCH, false), "满批 + 有预算 ⇒ 续拉");
        assert!(
            should_continue(BATCH + 1, BATCH, false),
            "多实例同组时可能超 batch"
        );
    }

    #[test]
    fn partial_batch_stops_because_stream_is_drained() {
        assert!(!should_continue(BATCH - 1, BATCH, false));
        assert!(!should_continue(1, BATCH, false));
    }

    #[test]
    fn empty_batch_stops() {
        assert!(!should_continue(0, BATCH, false));
        assert!(!should_continue(0, 0, false), "batch 配成 0 时也不得空转");
    }

    #[test]
    fn budget_exhausted_stops_even_if_backlog_remains() {
        // 这是「不饿死同分支」的那条线：积压再多，预算用尽就得返回
        assert!(!should_continue(BATCH, BATCH, true));
    }

    /// 回收批受预算约束：预算已尽 ⇒ 本 tick 不回收（遗孤留下个 tick）。
    /// 这是「单 tick 最坏 = 预算 + 一整批」的那条线。
    #[test]
    fn reclaim_is_skipped_once_budget_is_spent() {
        assert!(should_reclaim(false), "预算未尽 ⇒ 可以回收");
        assert!(
            !should_reclaim(true),
            "预算已尽 ⇒ 不再追加一整批，否则同分支任务被饿"
        );
    }

    #[test]
    fn purge_is_throttled_to_the_min_interval() {
        // 进程刚起（从没清过）：第一轮就到期
        assert!(purge_due(1_000, 0));
        assert!(purge_due(1_000, -5), "脏值（时钟回拨）也按到期处理");
        // 刚清过：不到期
        assert!(!purge_due(1_000, 1_000));
        assert!(!purge_due(1_000 + M - 1, 1_000), "差 1 秒都不清");
        // 满间隔：到期
        assert!(purge_due(1_000 + M, 1_000));
        assert!(purge_due(1_000 + M * 60, 1_000));
    }
}
