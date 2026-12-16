//! 内容包目录（repo 层）：远程索引地址的读取。
//!
//! `settings_http/pack_catalog/remote.rs` 的那条 site_settings 查询住这里 ——
//! H 层新文件零 SQL（FRAME §2）。

use sqlx::PgPool;

/// 远程市场索引地址（`marketplace_index_url`）；未配置或为空返回 `None`。
pub async fn marketplace_index_url(
    db: &PgPool,
) -> Result<Option<String>, sqlx::Error> {
    let v: Option<String> = sqlx::query_scalar(
        "SELECT value FROM site_settings WHERE name = 'marketplace_index_url'",
    )
    .fetch_optional(db)
    .await?
    .flatten();
    Ok(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
}
