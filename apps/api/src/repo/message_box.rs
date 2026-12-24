//! 私信信箱操作的 SQL 唯一居所（FRAME §2：H 层禁 sqlx）。
//!
//! 2026-12-23 IA v2.5 起新增的 SQL 落这里；`community_http/message_box.rs`
//! 里既有的 7 处是存量债（layer_baseline 收着，只许瘦不许胖），这次只把
//! **新加的**「整收件箱置已读」下沉，不顺手翻旧账。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 全部私信，或仅主收件箱的全部通知，置已读。
pub async fn mark_all_read(
    db: &PgPool,
    me: i64,
    notices: bool,
) -> DomainResult<u64> {
    let n = sqlx::query(
        "UPDATE messages SET unread = false, \
                read_at = COALESCE(read_at, now()) \
         WHERE receiver_id = $1 AND location = 1 AND unread \
           AND $2 = (sender_id IS NULL OR kind IS NOT NULL) \
           AND (NOT $2 OR folder IS NULL)",
    )
    .bind(me)
    .bind(notices)
    .execute(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected();
    Ok(n)
}
