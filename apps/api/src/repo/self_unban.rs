//! 自助解封令牌（0576，2026-12-22）的 SQL 唯一居所：一次性令牌只存
//! sha3-256，明文只进封禁邮件；用户点 /self-unban?token=… 匿名提交。
//! 消费方 admin_http/user_status_notify.rs（封禁时签发）与
//! gaps_http/classes_public.rs（POST /auth/self-unban 核销）。
//! 与 0369 的申诉令牌（cheat_appeals.rs）同一模式，分列不分表。
//! 0581 起，离开 status=2 或同状态重写会由 users 触发器焚掉旧令牌；
//! 核销本身只按 token 哈希做单条条件 UPDATE，杜绝按 uid 的旧入口。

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

/// 核销 SQL 的唯一来源：身份只由 sha3 摘要决定，不接收 uid。
/// 一行条件 UPDATE 同时完成 status 2→0、标记已用、焚令牌；0 行即过期/
/// 已用/已焚/状态已变（含并发重放）。0581 的状态触发器在 UPDATE 前还会
/// 再清一次旧令牌，但这里仍显式把哈希放进 WHERE，不能靠先查后按 uid 核销。
const REDEEM_SQL: &str = "UPDATE users SET status = 0, \
         self_unban_used = true, self_unban_token_hash = NULL, \
         self_unban_token_expires_at = NULL \
     WHERE self_unban_token_hash = $1 \
       AND self_unban_token_expires_at > now() \
       AND status = 2 AND NOT self_unban_used \
     RETURNING id";

/// 按明文令牌原子核销，返回被解封的用户 id。
pub async fn redeem_by_token(
    repo: &Repo,
    plain: &str,
) -> Result<Option<i64>, Error> {
    sqlx::query_scalar(REDEEM_SQL)
        .bind(sha3_hex(plain.trim()))
        .fetch_optional(&repo.db)
        .await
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
mod tests;
