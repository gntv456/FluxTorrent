//! `achievement_grant` 的真库冒烟（`#[ignore]` 门控：CI 无数据库）。
//! cargo test --manifest-path apps/worker/Cargo.toml
//!   --bin flux-worker achv_dormant -- --ignored --nocapture
//!
//! 用途：2026-11-23 dev.44 上线后 achievement_grant 报
//! `column m.metric does not exist`，而同形状 SQL 手跑通过——
//! 需要在真函数上复现才能定位。
//!
//! ⚠ 这个测试会真的跑一轮授予（含发奖、发通知），只对本地开发库跑。
//! 成就通知的写入/闸门行为另见 `achv_pm/tests.rs`（那边不发奖，只测 PM）。

use sqlx::PgPool;

use super::achievement_grant;

async fn pool() -> PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(2)
        .connect(&url)
        .await
        .expect("connect")
}

#[tokio::test]
#[ignore]
async fn achievement_grant_on_live_db() {
    let db = pool().await;
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT metric, sql_expr
         FROM achievement_metrics ORDER BY position",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    eprintln!("registry rows = {}", rows.len());
    eprintln!(
        "names = {:?}",
        rows.iter().map(|(m, _)| m).collect::<Vec<_>>()
    );
    let n = achievement_grant(&db).await.expect("grant must succeed");
    eprintln!("grant ok, n = {n}");
}
