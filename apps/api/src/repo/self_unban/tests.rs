//! DB 级测试（`#[ignore]` 门控：CI 无数据库，本地实连跑）：
//! `cargo test -p flux-api repo::self_unban -- --ignored --test-threads=1`
//! 另含不连库的 SQL/迁移静态约束测试，CI 可直接跑。

use super::sha3_hex;
use super::{eligible, issue_token, redeem_by_token, REDEEM_SQL};

const MIGRATION: &str = include_str!(
    "../../../migrations/0581_self_unban_token_and_risk_latch.sql"
);

#[test]
fn redeem_is_bound_to_token_hash_not_uid() {
    for needle in [
        "self_unban_token_hash = $1",
        "self_unban_token_expires_at > now()",
        "status = 2",
        "NOT self_unban_used",
        "RETURNING id",
    ] {
        assert!(REDEEM_SQL.contains(needle), "核销 SQL 缺 {needle}");
    }
    assert!(!REDEEM_SQL.contains("WHERE id = $1"), "不得再按 uid 核销");
}

#[test]
fn migration_clears_token_on_every_status_write() {
    assert!(MIGRATION.contains("BEFORE UPDATE OF status ON users"));
    assert!(MIGRATION.contains("NEW.self_unban_token_hash := NULL;"));
    assert!(MIGRATION.contains("NEW.status IS DISTINCT FROM OLD.status"));
    assert!(MIGRATION.contains("OR NEW.status = 2"));
    assert!(MIGRATION.contains("WHERE status <> 2"));
}

const TAG: &str = "__unban_db_t";

async fn pool() -> sqlx::PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:_YLzbU1D8ktsL0Kz4NSqycqRkgrbhW5r\
         @127.0.0.1:5432/fluxtorrent"
            .into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(2)
        .connect(&url)
        .await
        .expect("连不上测试库")
}

/// 建一个被封、机会未用的用户，返回 uid。
async fn mk_banned(db: &sqlx::PgPool) -> i64 {
    let name = format!(
        "{TAG}{}{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis()
    );
    sqlx::query_scalar(
        "INSERT INTO users (username, email, pass_hash, passkey, status) \
         VALUES ($1, $1 || '@dbt.invalid', 'x', \
                 gen_random_uuid()::text::char(32), 2) RETURNING id",
    )
    .bind(&name)
    .fetch_one(db)
    .await
    .expect("建被封测试用户")
}

async fn cleanup(db: &sqlx::PgPool) {
    sqlx::query("DELETE FROM users WHERE username LIKE $1")
        .bind(format!("{TAG}%"))
        .execute(db)
        .await
        .expect("清测试用户");
}

fn repo_of(db: &sqlx::PgPool) -> super::Repo {
    super::Repo {
        db: db.clone(),
        read_db: db.clone(),
    }
}

#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn redeem_by_token_is_single_use_and_atomic() {
    let db = pool().await;
    cleanup(&db).await;
    let repo = repo_of(&db);
    let uid = mk_banned(&db).await;
    let plain = issue_token(&repo, uid).await.expect("issue");
    assert!(plain.starts_with("unb_"));
    let stored: Option<String> = sqlx::query_scalar(
        "SELECT self_unban_token_hash FROM users WHERE id = $1",
    )
    .bind(uid)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(stored, Some(sha3_hex(&plain)));
    let mut wrong = plain.clone();
    wrong.pop();
    assert_eq!(redeem_by_token(&repo, &wrong).await.unwrap(), None);
    assert!(eligible(&repo, uid).await, "错令牌不得核销");
    let padded = format!("  {plain} ");
    assert_eq!(redeem_by_token(&repo, &padded).await.unwrap(), Some(uid));
    let (status, used, hash): (i16, bool, Option<String>) = sqlx::query_as(
        "SELECT status, self_unban_used, self_unban_token_hash \
             FROM users WHERE id = $1",
    )
    .bind(uid)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!((status, used, hash), (0, true, None));
    assert_eq!(redeem_by_token(&repo, &plain).await.unwrap(), None);
    assert!(!eligible(&repo, uid).await);
    cleanup(&db).await;
}

#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn reissue_replaces_old_token_and_expiry_honoured() {
    let db = pool().await;
    cleanup(&db).await;
    let repo = repo_of(&db);
    let uid = mk_banned(&db).await;
    let a = issue_token(&repo, uid).await.unwrap();
    let b = issue_token(&repo, uid).await.unwrap();
    assert_ne!(a, b);
    let stored: Option<String> = sqlx::query_scalar(
        "SELECT self_unban_token_hash FROM users WHERE id = $1",
    )
    .bind(uid)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(stored, Some(sha3_hex(&b)));
    assert_eq!(redeem_by_token(&repo, &a).await.unwrap(), None);
    sqlx::query(
        "UPDATE users SET self_unban_token_expires_at = \
             now() - interval '1s' WHERE id = $1",
    )
    .bind(uid)
    .execute(&db)
    .await
    .unwrap();
    assert_eq!(redeem_by_token(&repo, &b).await.unwrap(), None);
    let status: i16 =
        sqlx::query_scalar("SELECT status FROM users WHERE id = $1")
            .bind(uid)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(status, 2);
    cleanup(&db).await;
}

#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn status_write_invalidates_token_across_restore_and_reban() {
    let db = pool().await;
    cleanup(&db).await;
    let repo = repo_of(&db);
    let uid = mk_banned(&db).await;
    let old = issue_token(&repo, uid).await.unwrap();
    // 管理员单人恢复：触发器必须焚令牌，不能等 redeem 才发现未封。
    sqlx::query("UPDATE users SET status = 0 WHERE id = $1")
        .bind(uid)
        .execute(&db)
        .await
        .unwrap();
    let hash: Option<String> = sqlx::query_scalar(
        "SELECT self_unban_token_hash FROM users WHERE id = $1",
    )
    .bind(uid)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(hash, None);
    assert_eq!(redeem_by_token(&repo, &old).await.unwrap(), None);
    // 批量/worker 形态的再封：直接写 status，不签发新令牌。
    sqlx::query("UPDATE users SET status = 2, forumpost = FALSE WHERE id = $1")
        .bind(uid)
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(redeem_by_token(&repo, &old).await.unwrap(), None);
    // 显式重写 status=2（已是封禁态）也必须焚掉旧令牌；单人入口随后会
    // 走 issue_token 重新签发，批次/worker 入口不能复用旧凭据。
    let second = issue_token(&repo, uid).await.unwrap();
    sqlx::query("UPDATE users SET status = 2 WHERE id = $1")
        .bind(uid)
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(redeem_by_token(&repo, &second).await.unwrap(), None);
    let fresh = issue_token(&repo, uid).await.unwrap();
    assert_eq!(redeem_by_token(&repo, &fresh).await.unwrap(), Some(uid));
    cleanup(&db).await;
}

#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn redeem_refuses_used_account() {
    let db = pool().await;
    cleanup(&db).await;
    let repo = repo_of(&db);
    let uid = mk_banned(&db).await;
    sqlx::query("UPDATE users SET self_unban_used = true WHERE id = $1")
        .bind(uid)
        .execute(&db)
        .await
        .unwrap();
    let t = issue_token(&repo, uid).await.unwrap();
    assert_eq!(redeem_by_token(&repo, &t).await.unwrap(), None);
    let status: i16 =
        sqlx::query_scalar("SELECT status FROM users WHERE id = $1")
            .bind(uid)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(status, 2);
    cleanup(&db).await;
}
