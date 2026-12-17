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

/// 用户上传/下载快照的串行化锁名（`pg_try_advisory_xact_lock(hashtext($1))`）。
/// 与 `locks.rs` 的 job 锁共用 `hashtext` 取键方式（key 文本不同）。
/// **两条写 `users.uploaded/downloaded` 的路径共用这一把**：本文件的点刷
/// （try-lock，抢不到让出）与 `reconcile::reconcile_snapshots` 的 6h 对账
/// （阻塞等锁；2026-12-17 主站死锁现场定死的对手方就是这两条）。
pub(crate) const USER_FLUSH_LOCK: &str = "announce:user_flush";

/// 用户上传/下载快照点刷——仅本轮有事件的用户（P0-1：权威在流水，
/// 快照仅展示）。`users.uploaded/downloaded` 完全由本语句从流水派生，
/// 没有逐事件累加。
///
/// ⚠️ 必须串行化，且**抢不到锁就跳过**（2026-12-05 dev.4/dev.5 两次实测）：
/// 主 worker 与两个 announce 副本各自一轮结束后都对「本轮有事件的用户」
/// 点刷，同一行被多条语句更新。dev.4 用 `WHERE id = ANY($1)`，42 分钟死锁
/// 4 次；dev.5 改成「各事务内按 id 升序加锁」（`IN (SELECT unnest ORDER BY 1)`，
/// 升序已实测成立），上线 6 分钟后两条升序写法照样互锁——排序不是充分条件。
/// 被回滚的一轮不丢数据（幂等重算；两次实测 users 快照与流水派生值偏差
/// 均为 0 用户），但每小时刷 ERROR。
///
/// 为什么是 try-lock 而不是阻塞等锁：本函数在消费循环里同步执行，阻塞 =
/// 把 tick 堵死（见 [`flush_touched_torrents`] 文档里的实测事故）。跳过是
/// 安全的——快照是派生值，被跳过的用户里有活跃用户，下一轮必然再被 touch，
/// 另有 6h 全量对账兜底；与种子点刷「抢不到就让别的实例刷」同一纪律。
/// 用事务级而非会话级咨询锁：随事务结束自动释放，实例崩溃不留残锁。
pub(crate) async fn flush_user_snapshots(
    db: &PgPool,
    touched_users: &BTreeSet<i64>,
) -> anyhow::Result<()> {
    if touched_users.is_empty() {
        return Ok(());
    }
    let users: Vec<i64> = touched_users.iter().copied().collect();
    let mut tx = db.begin().await?;
    let locked: bool =
        sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtext($1))")
            .bind(USER_FLUSH_LOCK)
            .fetch_one(&mut *tx)
            .await?;
    if !locked {
        // 他实例正在点刷：本轮让出。未提交的 Transaction 在 drop 时自动
        // ROLLBACK；没拿到咨询锁，也没有行锁需要释放。
        return Ok(());
    }
    // 一个 LATERAL 子查询同时取 up/down（2026-12-05）：旧写法是两个相关
    // 子查询（uploaded 一个、downloaded 一个），结构相同、只是取的列不同，
    // 同一批流水堆页被扫两遍。主站实测（150 用户）：12,941 缓冲页 / 44ms
    // → 6,267 页 / 23.5ms，堆页访问正好减半；全部 4,687 用户逐行比对零差异。
    // 不加 schema、不加迁移、不改语义。锁保护不变（见函数文档）。
    sqlx::query(
        "UPDATE users u SET \
         uploaded = s.new_up, downloaded = s.new_down \
         FROM ( \
           SELECT t.id, \
                  COALESCE(bb.base_up, 0) + COALESCE(l.up, 0) AS new_up, \
                  COALESCE(bb.base_down, 0) + COALESCE(l.down, 0) AS new_down \
           FROM unnest($1::bigint[]) AS t(id) \
           LEFT JOIN balance_baseline bb ON bb.user_id = t.id \
           LEFT JOIN LATERAL ( \
             SELECT sum(delta_up) AS up, sum(delta_down) AS down \
             FROM traffic_ledger WHERE user_id = t.id \
           ) l ON true \
         ) s \
         WHERE u.id = s.id",
    )
    .bind(&users)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests;
