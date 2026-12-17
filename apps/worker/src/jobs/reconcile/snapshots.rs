//! 全量快照对账 [`reconcile_snapshots`]（2026-12-17 自 reconcile.rs 拆出）。
//!
//! ⚠️ 这个函数与 `announce_flush::flush_user_snapshots` 是**同一张表同一组列的
//! 两条写路径**，而且此前各按自己的顺序给 `users` 行加写锁：
//!
//!   · 点刷：每分钟 × 三个 worker 实例，`UPDATE users … FROM (unnest($1))`，
//!     约 150 个活跃用户，事务级咨询锁 try-lock 串行化（只管点刷对点刷）；
//!   · 对账（本函数）：每 6h **且每次 worker 启动首轮**（`tick6h` 首轮不跳过），
//!     此前是一条**无 WHERE 的全表 `UPDATE users`**——主站单语句 1.4~6 秒、
//!     持有全部 4,696 行的行锁直到提交。
//!
//! 2026-12-17 主站开 `log_error_verbosity=verbose` 抓到的死锁现场（原文）：
//! 被回滚方 = 点刷语句，对手方 = 本函数的全表语句，上下文
//! `while updating tuple (0,9) in relation "users"`。24h 内 3 次，其中一次正好
//! 落在发版重启后第 2 秒——不是「升级窗口噪音」，是每次重启都在掷骰子。
//! 根因不是行序（dev.5 证明排序不是充分条件），是**对账给 99.94% 不需要写的行
//! 也加了写锁**：主站实测同一时刻全表只有 3 行的快照 ≠ 基线+流水。
//!
//! 三处改动，缺一不可：
//!  ① **只写漂移行**：`WHERE (u.uploaded, u.downloaded)
//!     IS DISTINCT FROM (s.new_up, s.new_down)`
//!     ——锁面从全表降到个位数，对账语义不变（漂移行照样被纠正）；
//!  ② **与点刷共用同一把咨询锁** `announce:user_flush`：剩下的少数行即便与点刷
//!     撞上也不会互等。对账是**阻塞等锁**（它是 6h 一次的后台任务，等几十毫秒
//!     无害），点刷仍是 try-lock 让出（它在消费循环里同步执行，不能被堵）。
//!     持锁期间只跑一条 ~57ms 的语句，点刷几乎不会撞上，撞上就让出、下一轮补；
//!  ③ **相关子查询 → 一次 LATERAL 聚合**：与点刷语句同构，主站只读实测
//!     整条 62ms vs 旧写法均值 1,393ms。新旧写法在主站 4,696 行上逐行比对
//!     对称差为 0（见 reconcile/tests.rs 头注释的验证清单）。
//!
//! 不改 `refresh_all_peer_counts`（种子侧对账，与本问题无关）。

use sqlx::PgPool;

use super::super::announce_flush::USER_FLUSH_LOCK;

/// P0-1 兜底纠偏：全量重算 users 快照（每 6h 一次）。快照权威在流水；
/// 增量化后的点刷可能因历史漂移累积误差，低频全量对账收敛。
/// 返回本次真正改写的用户行数（0 = 快照与流水全站一致）。
pub async fn reconcile_user_snapshots(db: &PgPool) -> anyhow::Result<u64> {
    let mut tx = db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(USER_FLUSH_LOCK)
        .execute(&mut *tx)
        .await?;
    let r = sqlx::query(
        "UPDATE users u SET uploaded = s.new_up, downloaded = s.new_down \
         FROM ( \
           SELECT t.id, \
                  COALESCE(bb.base_up, 0) + COALESCE(l.up, 0) AS new_up, \
                  COALESCE(bb.base_down, 0) + COALESCE(l.down, 0) AS new_down \
           FROM users t \
           LEFT JOIN balance_baseline bb ON bb.user_id = t.id \
           LEFT JOIN LATERAL ( \
             SELECT sum(delta_up) AS up, sum(delta_down) AS down \
             FROM traffic_ledger WHERE user_id = t.id \
           ) l ON true \
         ) s \
         WHERE u.id = s.id \
           AND (u.uploaded, u.downloaded) \
               IS DISTINCT FROM (s.new_up, s.new_down)",
    )
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(r.rows_affected())
}
