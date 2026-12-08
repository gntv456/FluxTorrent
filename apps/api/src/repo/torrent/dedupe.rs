//! 发种判重查询（R 层：SQL 唯一居住地，H 层禁 SQL）。
//!
//! 盖戳后与盖戳前两种 hash 任一命中即视为同一颗内容：
//! `stamp_source` 会把 `info_hash` 与 `raw_info_hash` **双写**成盖戳后的值
//! （库里存的就是那一对），而盖戳功能上线前入库的老行只有原始 hash。
//! 2026-12-08 实测：判重若只在盖戳前按原始 hash 查，永远查不到既有行 ⇒
//! 同一作者删种后重发恒回「种子重复」（墓碑复活路径等于没接上）。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 命中行的 `(id, owner_id, approval_status)`；无命中回 `None`。
pub async fn find_existing(
    db: &PgPool,
    hashes: &[String],
) -> DomainResult<Option<(i64, Option<i64>, i16)>> {
    sqlx::query_as(
        "SELECT id, owner_id, approval_status FROM torrents WHERE \
         info_hash = ANY($1::text[]) OR raw_info_hash = ANY($1::text[]) \
         ORDER BY id LIMIT 1",
    )
    .bind(hashes)
    .fetch_optional(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))
}
