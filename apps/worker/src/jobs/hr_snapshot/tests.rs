//! `build_snapshots` 的真库测试（`#[ignore]` 门控，CI 无库）：
//! `cargo test --bin flux-worker hr_snapshot_ -- --ignored --nocapture`
//!
//! 调用的是生产函数本身——它拼出的 SQL 原样进 PG。这条 SQL 里有 `--` 注释
//! 与 Rust `\` 续行混排（历史上出过「注释吞掉下一行语句 → 500」），静态
//! 守卫查不到，只有真执行能证明它没被吞。主体用 `Result`：成败都清理。

use anyhow::{ensure, Context, Result};

use super::*;

fn db_url() -> String {
    std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    })
}

/// 借一对「尚无 snatch 记录」的真实 (用户, 可见种子) 组合。
async fn pick_pair(db: &sqlx::PgPool) -> Result<(i64, i64)> {
    let row: Option<(i64, i64)> = sqlx::query_as(
        "SELECT u.id, t.id FROM users u \
         JOIN torrents t ON t.approval_status = 1 \
         WHERE u.status < 2 AND u.created_at < now() - interval '30 days' \
           AND NOT user_can(u.id, 'hr.exempt') \
           AND NOT EXISTS (SELECT 1 FROM seedbox_effective sp \
                           WHERE sp.user_id = u.id AND sp.hnr_exempt) \
           AND NOT EXISTS (SELECT 1 FROM snatches s \
                           WHERE s.user_id = u.id AND s.torrent_id = t.id) \
           AND NOT EXISTS (SELECT 1 FROM hr_snapshots h \
                           WHERE h.user_id = u.id AND h.torrent_id = t.id) \
         ORDER BY u.id DESC, t.id DESC LIMIT 1",
    )
    .fetch_optional(db)
    .await?;
    row.context("本地库找不到可借的 (用户, 种子) 组合——测试无法造数")
}

/// 清掉本测试造的两行（成败都跑；库是本地开发库）。
async fn cleanup(db: &sqlx::PgPool, uid: i64, tid: i64) {
    for sql in [
        "DELETE FROM hr_snapshots WHERE user_id = $1 AND torrent_id = $2",
        "DELETE FROM snatches WHERE user_id = $1 AND torrent_id = $2",
    ] {
        let _ = sqlx::query(sql).bind(uid).bind(tid).execute(db).await;
    }
}

/// 造一条「30 分钟前完成、下载量达标」的 snatch，调用生产函数，
/// 断言：建出 1 条快照；required_seconds/deadline 与直接按公式算的一致；
/// 再调一次不重复建（幂等）。
#[tokio::test]
#[ignore]
async fn hr_snapshot_build_creates_correct_row_and_is_idempotent() {
    let db = sqlx::postgres::PgPoolOptions::new()
        .max_connections(4)
        .connect(&db_url())
        .await
        .expect("连本地库");
    let pair = pick_pair(&db).await.expect("借 (用户, 种子) 组合");
    let r = body(&db, pair.0, pair.1).await;
    cleanup(&db, pair.0, pair.1).await;
    if let Err(e) = &r {
        eprintln!("hr_snapshot 测试失败: {e:#}");
    }
    r.expect("hr_snapshot 测试主体失败");
}

async fn body(db: &sqlx::PgPool, uid: i64, tid: i64) -> Result<()> {
    // 设定：扫描窗口 2h、基准 48h/14 天、保护期 0
    let d = SiteDefaults {
        lookback_h: 2,
        seed_hours: 48,
        days: 14,
    };
    let seed_hours_rule: Option<String> = sqlx::query_scalar(
        "SELECT hr_policy->>'seed_hours' FROM torrents WHERE id = $1",
    )
    .bind(tid)
    .fetch_one(db)
    .await?;
    ensure!(
        !matches!(seed_hours_rule.as_deref(), Some("0")),
        "借到的种子 hr_policy 把 seed_hours 设成 0，换一对再测"
    );

    sqlx::query(
        "INSERT INTO snatches (user_id, torrent_id, seeding, leeching, \
                              completed_at, last_seen_at, seeded_seconds, \
                              downloaded) \
         SELECT $1, $2, false, false, now() - interval '30 minutes', now(), 0, \
                (size * 104 / 1000 + 1)::bigint \
         FROM torrents WHERE id = $2",
    )
    .bind(uid)
    .bind(tid)
    .execute(db)
    .await
    .context("造 snatch")?;
    let downloaded: i64 = sqlx::query_scalar(
        "SELECT downloaded FROM snatches \
         WHERE user_id = $1 AND torrent_id = $2",
    )
    .bind(uid)
    .bind(tid)
    .fetch_one(db)
    .await?;
    ensure!(downloaded > 0, "下载量造数失败（=0），测试会空跑");

    // ── 第一次：应建 1 条 ──
    let n = build_snapshots(db, &d).await?;
    ensure!(
        n >= 1,
        "调用成功但一条快照都没建（n={n}）——SQL 可能被注释吞了"
    );

    let (req, deadline): (i32, chrono::DateTime<chrono::Utc>) = sqlx::query_as(
        "SELECT required_seconds, deadline FROM hr_snapshots \
         WHERE user_id = $1 AND torrent_id = $2",
    )
    .bind(uid)
    .bind(tid)
    .fetch_one(db)
    .await
    .context("没查到刚建的快照")?;

    // 按同一公式独立算一遍期望值
    let (want_req, want_deadline): (i64, chrono::DateTime<chrono::Utc>) =
        sqlx::query_as(
            "SELECT hr_reduced_seed_hours( \
                    COALESCE((t.hr_policy->>'seed_hours')::int, \
                              $3), u.class_id, \
                    (SELECT COALESCE(sum(sx.seeded_seconds), 0)::bigint / 3600 \
                     FROM snatches sx WHERE sx.user_id = u.id \
                       AND sx.completed_at >= s.completed_at)::int) \
                       ::bigint * 3600, \
                s.completed_at + make_interval(days => hr_reduced_days( \
                    COALESCE((t.hr_policy->>'days')::int, $4), u.class_id)) \
         FROM snatches s JOIN torrents t ON t.id = s.torrent_id \
         JOIN users u ON u.id = s.user_id \
         WHERE s.user_id = $1 AND s.torrent_id = $2",
        )
        .bind(uid)
        .bind(tid)
        .bind(d.seed_hours as i32)
        .bind(d.days as i32)
        .fetch_one(db)
        .await?;
    ensure!(
        i64::from(req) == want_req,
        "required_seconds 不符：实际 {req}，公式算的 {want_req}"
    );
    ensure!(
        deadline == want_deadline,
        "deadline 不符：实际 {deadline}，公式算的 {want_deadline}"
    );
    let status: String = sqlx::query_scalar(
        "SELECT status FROM hr_snapshots \
             WHERE user_id = $1 AND torrent_id = $2",
    )
    .bind(uid)
    .bind(tid)
    .fetch_one(db)
    .await?;
    ensure!(status == "open", "新建快照状态应为 open，实际 {status}");

    // ── 第二次：幂等，不重复建 ──
    let total_before: i64 =
        sqlx::query_scalar("SELECT count(*) FROM hr_snapshots")
            .fetch_one(db)
            .await?;
    let _ = build_snapshots(db, &d).await?;
    let total_after: i64 =
        sqlx::query_scalar("SELECT count(*) FROM hr_snapshots")
            .fetch_one(db)
            .await?;
    ensure!(
        total_before == total_after,
        "第二次调用不应再建快照：{total_before} → {total_after}"
    );

    Ok(())
}
