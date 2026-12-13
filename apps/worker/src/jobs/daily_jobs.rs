//! 日任务批（tick1d）。从 run.rs 拆出（行数门禁）。
//!
//! 背景（2026-12-12 修复）：这批任务此前挂在 tick1d 上，而 run.rs 对 tick1d
//! 写的是「首轮跳过」。`tokio::time::interval` 的第一次 tick 是**立即**触发的，
//! 跳掉它之后要等进程活满 24 小时才跑第一轮。worker 每次发版都重启，主站
//! 自 12-03 起没有一次活满 24h ⇒ 下面 8 个任务 **216 小时没运行**，
//! `job_status` 全部停在 12-03 03:01 且**零报错**——静默停摆。
//! 连带后果之一：0546 的 announce_seen 日分区自 12-07 起一个都没建出来，
//! 930 万行全落 default 分区，清理退化成逐行 DELETE（591ms/次、每 7s 一次，
//! 占全库执行时间 12%）。
//!
//! 同文件 tick6h 分支早有结论：进程相对计时器重启归零，「重启即补一轮」才对。
//! 这批任务都幂等 + advisory lock（多实例只有一个真执行），重跑无副作用。
//! 现由 run.rs 在进程启动后延迟 90s 补跑一轮，之后每 24h 一轮。
//!
//! 写法说明：这里用 `run_daily` 而不是 run.rs 的 `shard_lock!` 宏——那是
//! 文件级 `macro_rules!`，可见性依赖模块声明顺序；展开后的两步
//!（分片判定 + with_lock）在本模块直接写出来，自洽且不依赖宏的位置。
//! 注意分片判定只跳过**这一个** job，绝不能用 `continue`/提前返回掀掉整批
//!（2026-11-06 事故，见 run.rs 对应注释）。

use super::*;
use sqlx::PgPool;

/// 分片内才执行（与 run.rs 的 shard_lock! 等价）。`shard` 由调用方传入——
/// 它在 run_all 开头算一次、整个循环复用，不必每个 job 重读环境变量。
async fn run_daily<F, T>(
    db: &PgPool,
    shard: &Option<Vec<String>>,
    key: &'static str,
    fut: F,
) where
    F: std::future::Future<Output = anyhow::Result<T>>,
{
    if job_in_shard(key, shard) {
        with_lock(db, &format!("job:{key}"), fut).await;
    }
}

/// 顺序执行，每个任务各自 advisory lock（多实例只有一个真正执行）。
pub(super) async fn daily_jobs(db: &PgPool, shard: &Option<Vec<String>>) {
    run_daily(db, shard, "ensure_partitions", ensure_partitions(db)).await;
    // 0368 M2 风险评分全量轮（权重调参安全网）
    run_daily(db, shard, "risk_score_daily", risk_score_daily(db)).await;
    run_daily(db, shard, "reg_cleanup", reg_cleanup(db)).await;
    // 匿名统计（0276）：体内自查开关
    run_daily(db, shard, "usage_stats", usage_stats_report(db)).await;
    // 自动审种每日摘要（0400 §4.3）
    run_daily(
        db,
        shard,
        "auto_review_digest",
        auto_review_digest::auto_review_digest(db),
    )
    .await;
    // 月度契约结算（0424 同类站对标 A2）：月初跑，结算上月契约。
    // 日频安全：只动 status='open' 且 month=上月的行，幂等。
    run_daily(db, shard, "contract_settle", contract_settle(db)).await;
    // 反作弊规则集回测（P-471）：catalog 一直写着 24h，接日频，
    // 版本取表里最高的两版。
    run_daily(
        db,
        shard,
        "risk_backtest",
        risk_backtest::backtest_latest(db, 90),
    )
    .await;
    // IYUU 辅种缓存孤儿清理（0487 配套）：删种后的死行，日频兜底
    run_daily(db, shard, "iyuu_orphan_sweep", iyuu_orphan_sweep(db)).await;
}
