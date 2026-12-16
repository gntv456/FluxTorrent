//! 两步验证（TOTP）数据访问（repo 层）。
//!
//! `twofa_http/totp_toggle.rs` 的启用/关闭两个写口的 SQL 住这里 ——
//! H 层新文件零 SQL（FRAME §2）；校验与审计留在 H 层。

use sqlx::PgPool;

/// 待启用的密钥（setup 已生成、尚未 enable）：base32 文本。
pub async fn pending_totp_secret(
    db: &PgPool,
    user_id: i64,
) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT totp_secret FROM users WHERE id = $1 AND totp_secret \
         IS NOT NULL AND NOT totp_enabled",
    )
    .bind(user_id)
    .fetch_optional(db)
    .await
}

/// 已启用的密钥：base32 文本。未启用返回 `None`。
pub async fn enabled_totp_secret(
    db: &PgPool,
    user_id: i64,
) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT totp_secret FROM users WHERE id = $1 AND totp_enabled",
    )
    .bind(user_id)
    .fetch_optional(db)
    .await
}

/// 把 setup 过的密钥置为启用。
pub async fn enable_totp(db: &PgPool, user_id: i64) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE users SET totp_enabled = TRUE WHERE id = $1")
        .bind(user_id)
        .execute(db)
        .await?;
    Ok(())
}

/// 关闭两步验证并清除密钥。
pub async fn disable_totp(
    db: &PgPool,
    user_id: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE users SET totp_secret = NULL, \
     totp_enabled = FALSE WHERE id = $1",
    )
    .bind(user_id)
    .execute(db)
    .await?;
    Ok(())
}
