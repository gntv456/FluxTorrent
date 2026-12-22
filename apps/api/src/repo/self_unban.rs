//! 自助解封令牌（0576，2026-12-22）的 SQL 唯一居所：一次性令牌只存
//! sha3-256，明文只进封禁邮件；用户点 /self-unban?token=… 匿名提交。
//! 消费方 admin_http/user_status_notify.rs（封禁时签发）与
//! gaps_http/classes_public.rs（POST /auth/self-unban 核销）。
//! 与 0369 的申诉令牌（cheat_appeals.rs）同一模式，分列不分表。

use sqlx::Error;

use super::Repo;

/// 站点是否开启自助解封（self_unban_cooldown_hours > 0；缺键/非法按关）。
pub async fn feature_on(repo: &Repo) -> bool {
    sqlx::query_scalar(
        "SELECT COALESCE((SELECT value::float8 > 0 FROM site_settings \
         WHERE name = 'self_unban_cooldown_hours'), false)",
    )
    .fetch_one(&repo.db)
    .await
    .unwrap_or(false)
}

/// 该用户此刻是否值得签发令牌：被封 + 机会未用。
pub async fn eligible(repo: &Repo, uid: i64) -> bool {
    sqlx::query_scalar(
        "SELECT status = 2 AND NOT self_unban_used FROM users WHERE id = $1",
    )
    .bind(uid)
    .fetch_optional(&repo.db)
    .await
    .ok()
    .flatten()
        == Some(true)
}

/// 令牌有效期（小时）。不另设站点键：这是「封禁后看邮件的自然窗口」，
/// 不是运营参数；过期后仍可走申诉通道。
pub const TOKEN_TTL_HOURS: i64 = 72;

/// 签发：覆盖该用户旧的待用令牌（同刻只留一枚）。返回明文（只进邮件）。
pub async fn issue_token(repo: &Repo, uid: i64) -> Result<String, Error> {
    let raw: [u8; 24] = rand::random();
    let plain = format!("unb_{}", hex(&raw));
    sqlx::query(
        "UPDATE users SET self_unban_token_hash = $1, \
           self_unban_token_expires_at = \
             now() + make_interval(hours => $2::int) \
         WHERE id = $3",
    )
    .bind(sha3_hex(&plain))
    .bind(TOKEN_TTL_HOURS)
    .bind(uid)
    .execute(&repo.db)
    .await?;
    Ok(plain)
}

/// 摘要点查：返回（uid, status, used）；过期/已焚/不存在自然落空。
pub async fn lookup_by_token(
    repo: &Repo,
    plain: &str,
) -> Result<Option<(i64, i16, bool)>, Error> {
    sqlx::query_as(
        "SELECT id, status, self_unban_used FROM users \
         WHERE self_unban_token_hash = $1 \
           AND self_unban_token_expires_at > now()",
    )
    .bind(sha3_hex(plain.trim()))
    .fetch_optional(&repo.db)
    .await
}

/// 核销（单事务）：status 2→0 + 标记机会已用 + 焚令牌，三步同生共死。
/// 返回是否生效（0 行 = 并发重放或状态已变，调用方据此回滚/报错）。
pub async fn redeem(repo: &Repo, uid: i64) -> Result<u64, Error> {
    let mut tx = repo.db.begin().await?;
    let n = sqlx::query(
        "UPDATE users SET status = 0, self_unban_used = true, \
             self_unban_token_hash = NULL, self_unban_token_expires_at = NULL \
         WHERE id = $1 AND status = 2 AND self_unban_used = false \
           AND self_unban_token_expires_at > now()",
    )
    .bind(uid)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if n == 0 {
        tx.rollback().await?;
        return Ok(0);
    }
    tx.commit().await?;
    Ok(n)
}

fn sha3_hex(s: &str) -> String {
    use sha3::Digest;
    let mut h = sha3::Sha3_256::new();
    h.update(s.as_bytes());
    hex(&h.finalize())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    //! DB 级测试（`#[ignore]` 门控：CI 无数据库，本地实连跑）：
    //! `cargo test -p flux-api repo::self_unban -- --ignored --test-threads=1`
    //! 锁的是令牌链的真实 SQL 行为：签发→查到持有人→核销一次→重放 0 行。
    use super::*;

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

    /// 建一个被封、机会未用的用户，返回 (Repo 句柄用的池, uid)。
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

    fn repo_of(db: &sqlx::PgPool) -> Repo {
        Repo {
            db: db.clone(),
            read_db: db.clone(),
        }
    }

    #[tokio::test]
    #[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
    async fn issue_lookup_redeem_then_replay_is_zero() {
        let db = pool().await;
        cleanup(&db).await;
        let repo = repo_of(&db);
        let uid = mk_banned(&db).await;

        // 签发：明文带前缀；库里只存哈希，明文不出现在任何列
        let plain = issue_token(&repo, uid).await.expect("issue");
        assert!(plain.starts_with("unb_"));
        let stored: Option<String> = sqlx::query_scalar(
            "SELECT self_unban_token_hash FROM users WHERE id = $1",
        )
        .bind(uid)
        .fetch_one(&db)
        .await
        .unwrap();
        assert!(stored.is_some() && stored.as_deref() != Some(&plain));

        // 查询：正确明文命中持有人；错一个字符落空；trim 后仍命中
        let hit = lookup_by_token(&repo, &plain).await.unwrap();
        assert_eq!(hit.map(|(id, ..)| id), Some(uid));
        let mut wrong = plain.clone();
        wrong.pop();
        assert!(lookup_by_token(&repo, &wrong).await.unwrap().is_none());
        let padded = format!("  {plain} ");
        assert!(lookup_by_token(&repo, &padded).await.unwrap().is_some());

        // 未核销前：资格为真
        assert!(eligible(&repo, uid).await);

        // 核销一次：1 行；之后 status=0、机会已用、令牌已焚
        assert_eq!(redeem(&repo, uid).await.unwrap(), 1);
        let (status, used, hash): (i16, bool, Option<String>) = sqlx::query_as(
            "SELECT status, self_unban_used, self_unban_token_hash \
                 FROM users WHERE id = $1",
        )
        .bind(uid)
        .fetch_one(&db)
        .await
        .unwrap();
        assert_eq!((status, used, hash), (0, true, None));

        // 重放：同一令牌再查落空；再核销 0 行（并发/重放闸）
        assert!(lookup_by_token(&repo, &plain).await.unwrap().is_none());
        assert_eq!(redeem(&repo, uid).await.unwrap(), 0);
        // 机会用过后不再具备签发资格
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
        // 同刻只留一枚：旧令牌落空，新令牌命中
        assert!(lookup_by_token(&repo, &a).await.unwrap().is_none());
        assert!(lookup_by_token(&repo, &b).await.unwrap().is_some());

        // 过期即失效：把过期时间拨到过去
        sqlx::query(
            "UPDATE users SET self_unban_token_expires_at = \
                 now() - interval '1s' \
             WHERE id = $1",
        )
        .bind(uid)
        .execute(&db)
        .await
        .unwrap();
        assert!(lookup_by_token(&repo, &b).await.unwrap().is_none());
        // 过期后核销 0 行、状态不变
        assert_eq!(redeem(&repo, uid).await.unwrap(), 0);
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
    async fn redeem_refuses_unbanned_or_used_account() {
        let db = pool().await;
        cleanup(&db).await;
        let repo = repo_of(&db);
        let uid = mk_banned(&db).await;
        // 未被封（status=0）：即便持有效令牌也拒
        sqlx::query("UPDATE users SET status = 0 WHERE id = $1")
            .bind(uid)
            .execute(&db)
            .await
            .unwrap();
        let t = issue_token(&repo, uid).await.unwrap();
        assert!(lookup_by_token(&repo, &t).await.unwrap().is_some());
        assert_eq!(redeem(&repo, uid).await.unwrap(), 0);
        // 已用过机会（status 回 2 但 used=true）：拒
        sqlx::query(
            "UPDATE users SET status = 2, self_unban_used = true WHERE id = $1",
        )
        .bind(uid)
        .execute(&db)
        .await
        .unwrap();
        assert_eq!(redeem(&repo, uid).await.unwrap(), 0);
        let used: bool =
            sqlx::query_scalar("SELECT status = 2 FROM users WHERE id = $1")
                .bind(uid)
                .fetch_one(&db)
                .await
                .unwrap();
        assert!(used, "两次拒绝都不得改动封禁状态");

        cleanup(&db).await;
    }
}
