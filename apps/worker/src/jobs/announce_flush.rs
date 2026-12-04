//! announce 消费的做种计数点刷（2026-11-06 挪后台批次拆件）。
//!
//! 设计史与缺口收口全史见 [`flush_touched_torrents`]。

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};

use sqlx::PgPool;

/// 点刷在途标志：保证同一时刻只有一个计数点刷任务在跑（下一轮覆盖即可）。
static FLUSH_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
/// 上次点刷的 Unix 时刻（每实例 5 分钟最多一次）。
static LAST_FLUSH_AT: std::sync::atomic::AtomicI64 =
    std::sync::atomic::AtomicI64::new(0);
/// 全局点刷闸（Redis SETNX，60s TTL）——同一时刻只允许一个实例在点刷。
const FLUSH_LOCK_KEY: &str = "flux:announce:flush-lock";
/// 点刷的最小间隔（秒）：每实例 5 分钟最多刷一次。
const FLUSH_MIN_INTERVAL_SECS: i64 = 300;
/// 节流落空的种子暂存集：下轮点刷到期时一并取走（2026-12-04：小站新种
/// 六连 announce 全撞节流窗、seeders 快照滞留 0 长达 6h，靠 6h 对账兜底
/// 的缺口实证。SADD 落空 + SPOP 取走，TTL 防孤儿）。
const FLUSH_PENDING_KEY: &str = "flux:announce:flush-pending";

/// 快照点刷——仅本轮有事件的用户/种子（权威在流水，快照仅展示）。
///
/// 2026-11-06：点刷**挪到后台**、**全局单实例**、**5 分钟一次**。
///
/// 为什么挪走：点刷要走 snatches 的部分索引做 index-only scan，而
/// snatches 是高频 upsert 表 ⇒ 可见性图常脏 ⇒ index-only scan 退化成
/// 回表 ⇒ 实测单批 1,000 个种子要 30 秒（5,000 个要 104 秒）。放在
/// 消费循环里 await 等于**把整个 tick 堵死**：事件读不进来 → 积压
/// 永远消不掉（消费速率 1,667/分 < 生产 4,300/分）。
///
/// 为什么加闸：三个消费实例各自点刷 = 3 条重聚合并发，把 CPU 抢掉
/// 一半——实测**取消点刷后消费速率从 3,000/分 翻到 6,000/分**，lag
/// 从"反涨"变成净消 3,186/分。⇒ Redis SETNX 保证同一时刻只有一个实例
/// 在刷，且每实例 5 分钟最多刷一次；覆盖缺口由下一轮与 6h 全量对账
/// 兜底（计数是展示快照，权威在流水）。
///
/// 2026-12-04 缺口收口：节流期内**落空的种子不再丢弃**，SADD 进
/// FLUSH_PENDING_KEY 暂存（TTL 30 分钟防孤儿），下轮到期 SPOP 并入
/// 本轮集合一起刷。否则低流量站新种可能整轮错过节流窗，快照滞留旧值
/// 直到 6h 对账（百灵 164/166 实证）。
pub(crate) async fn flush_touched_torrents(
    db: &PgPool,
    redis: &mut redis::aio::ConnectionManager,
    touched_torrents: &BTreeSet<i64>,
) {
    let torrents: Vec<i64> = touched_torrents.iter().copied().collect();
    let pending_due = matches!(
        redis::cmd("EXISTS")
            .arg(FLUSH_PENDING_KEY)
            .query_async::<i64>(redis)
            .await,
        Ok(1)
    );
    if torrents.is_empty() && !pending_due {
        return;
    }
    // 暂存集续期：只要还在被 touch 就续，防活跃种被 TTL 掐掉。
    if !torrents.is_empty() {
        let _ = redis::cmd("SADD")
            .arg(FLUSH_PENDING_KEY)
            .arg(&torrents)
            .query_async::<i64>(redis)
            .await;
        let _ = redis::cmd("EXPIRE")
            .arg(FLUSH_PENDING_KEY)
            .arg(1800)
            .query_async::<()>(redis)
            .await;
    }
    let now = chrono::Utc::now().timestamp();
    let last = LAST_FLUSH_AT.load(Ordering::Relaxed);
    let due = now - last >= FLUSH_MIN_INTERVAL_SECS;
    if !due || FLUSH_IN_PROGRESS.swap(true, Ordering::Relaxed) {
        return;
    }
    // 全局锁：抢不到就让别的实例刷（本轮跳过，不排队）。
    let got: Option<String> = redis::cmd("SET")
        .arg(FLUSH_LOCK_KEY)
        .arg("1")
        .arg("NX")
        .arg("EX")
        .arg(60)
        .query_async(redis)
        .await
        .ok();
    if got.is_none() {
        FLUSH_IN_PROGRESS.store(false, Ordering::Relaxed);
        return;
    }
    LAST_FLUSH_AT.store(now, Ordering::Relaxed);
    // 暂存集取走（SPOP 返回 nil 时给空集）：含节流期落空的历史种子；
    // 与本轮 touched 天然可重复，刷侧幂等。
    let mut ids = torrents;
    if let Ok(v) = redis::cmd("SPOP")
        .arg(FLUSH_PENDING_KEY)
        .arg("count")
        .arg(5000)
        .query_async::<Vec<i64>>(redis)
        .await
    {
        ids.extend(v);
    }
    ids.sort_unstable();
    ids.dedup();
    let db2 = db.clone();
    tokio::spawn(async move {
        if let Err(e) =
            super::peer_counts::refresh_peer_counts_light(&db2, &ids).await
        {
            tracing::error!(?e, "做种计数点刷失败");
        }
        FLUSH_IN_PROGRESS.store(false, Ordering::Relaxed);
    });
}
