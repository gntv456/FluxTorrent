//! `reconcile` 的真库测试（从主文件按域拆出，守行数门 300）。
//!
//! 全部 `#[ignore]` 门控（CI 无数据库），用 bin target 跑：
//! `cargo test --manifest-path apps/worker/Cargo.toml --bin flux-worker \
//!  reconcile_ -- --ignored --nocapture`
//!
//! 2026-12-17 主站死锁现场（PG `log_error_verbosity=verbose` 抓到，原文见
//! 会话记录）定死了对手方：
//!   · 被回滚方 = `announce_flush::flush_user_snapshots`（每分钟、三实例、
//!     `UPDATE users … FROM (unnest($1))`，约 150 个活跃用户）
//!   · 对手方   = [`super::reconcile_snapshots`]（每 6h + **每次 worker 启动**，
//!     无 WHERE 的全表 `UPDATE users`，主站单语句 1.4~6 秒）
//! 两条语句各按自己的顺序给同一批 `users` 行加写锁 ⇒ 行序交叉即互等。
//! `flush_user_snapshots` 的事务级咨询锁只管 flush 对 flush，管不到对账。
//! 下面这组测试跑的就是**这两条生产语句本身**。

use super::reconcile_snapshots;
use crate::jobs::announce_flush::flush_user_snapshots;
use sqlx::PgPool;
use std::collections::BTreeSet;

async fn pool() -> PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(8)
        .connect(&url)
        .await
        .expect("connect")
}

/// 本地库至少要有这么多用户，否则「全表 × 子集」的交叉面太窄，测不出东西。
async fn user_ids(db: &PgPool, want: usize) -> Vec<i64> {
    let ids: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM users ORDER BY id LIMIT $1")
            .bind(want as i64)
            .fetch_all(db)
            .await
            .expect("users");
    assert!(
        ids.len() >= want,
        "本地库用户数不足 {want}（实际 {}），交叉面太窄",
        ids.len()
    );
    ids
}

fn is_deadlock(e: &sqlx::Error) -> bool {
    matches!(
        e,
        sqlx::Error::Database(db)
            if db.code().as_deref() == Some("40P01")
    )
}

/// 一个回合：三路 flush（互不相让的三个实例）与一次全表对账同时起跑。
/// 返回 (死锁次数, 其它错误文本)。
async fn round(db: &PgPool, ids: &[i64]) -> (usize, Option<String>) {
    let mut set = tokio::task::JoinSet::new();
    // 对账：全表、单语句、真实函数
    let dbr = db.clone();
    set.spawn(async move {
        let r = reconcile_snapshots(&dbr).await;
        r.err().map(|e| format!("{e:#}"))
    });
    // 三路点刷：各取一段用户（交叉重叠），真实函数
    for off in 0..3usize {
        let dbf = db.clone();
        let mut part: Vec<i64> =
            ids.iter().copied().skip(off * 7).take(60).collect();
        part.extend(ids.iter().copied().rev().take(40));
        let touched: BTreeSet<i64> = part.into_iter().collect();
        set.spawn(async move {
            let r = flush_user_snapshots(&dbf, &touched).await;
            r.err().map(|e| format!("{e:#}"))
        });
    }
    let mut deadlocks = 0usize;
    let mut other: Option<String> = None;
    while let Some(res) = set.join_next().await {
        let err = match res {
            Ok(e) => e,
            Err(j) => Some(format!("join: {j}")),
        };
        let Some(text) = err else { continue };
        if text.contains("40P01") || text.contains("deadlock detected") {
            deadlocks += 1;
        } else if other.is_none() {
            other = Some(text);
        }
    }
    (deadlocks, other)
}

/// 修后断言：同样的编排必须零死锁，且对账与点刷都真的执行了。
///
/// 夹具强度已由修复前的那一版证明：同一编排下 `reconcile_snapshots` 的
/// 无 WHERE 全表 UPDATE 与点刷在**第 0 回合**就互等（PG 40P01），修后 400
/// 回合 0 次。若这条测试开始失败，说明两条写路径又在 `users` 行上重叠了。
#[tokio::test]
#[ignore]
async fn reconcile_and_flush_do_not_deadlock() {
    let db = pool().await;
    let ids = user_ids(&db, 300).await;
    // 先把两段用户的快照故意写错：对账必须把它们纠正回流水派生值——
    // 证明「0 死锁」不是因为对账一行没改（空跑也算通过的假绿）。
    let victim: Vec<i64> = ids.iter().copied().take(40).collect();
    sqlx::query("UPDATE users SET uploaded = uploaded + 1 WHERE id = ANY($1)")
        .bind(&victim)
        .execute(&db)
        .await
        .expect("corrupt");
    let mut total = 0usize;
    let mut other: Option<String> = None;
    for _ in 0..400 {
        let (d, o) = round(&db, &ids).await;
        total += d;
        if other.is_none() {
            other = o;
        }
    }
    assert!(other.is_none(), "出现非死锁错误：{other:?}");
    assert_eq!(total, 0, "修复后仍有 {total} 次死锁");
    // 对账真的纠正了漂移行：写错的 40 个用户现在全部等于流水派生值
    let still: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM users u \
         WHERE u.id = ANY($1) \
           AND u.uploaded <> COALESCE((SELECT base_up FROM balance_baseline b \
             WHERE b.user_id = u.id), 0) \
             + COALESCE((SELECT sum(delta_up) FROM traffic_ledger l \
             WHERE l.user_id = u.id), 0)",
    )
    .bind(&victim)
    .fetch_one(&db)
    .await
    .expect("verify");
    assert_eq!(still, 0, "对账没有纠正写错的快照（{still} 个仍漂移）");
}
