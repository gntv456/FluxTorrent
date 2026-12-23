//! 私信信箱操作的 SQL 唯一居所（FRAME §2：H 层禁 sqlx）。
//!
//! 2026-12-23 IA v2.5 起新增的 SQL 落这里；`community_http/message_box.rs`
//! 里既有的 7 处是存量债（layer_baseline 收着，只许瘦不许胖），这次只把
//! **新加的**「整收件箱置已读」下沉，不顺手翻旧账。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 整个收件箱的**私信**置已读（`POST /messages/markread {all:true}`）。
///
/// 会话视图（`/messages/threads`）的列表行是会话不是信，前端拿不到消息
/// id，「全部已读」只能整箱操作。只动收件方这一端（`location = 1`），
/// 已删的不碰；系统通知（`sender_id IS NULL`）不碰——这是「私信」视图的
/// 按钮，通知的红点不该跟着消失（通知视图的已读按它自己的 id 列表走）。
///
/// 返回真实动到的行数。
pub async fn mark_all_pm_read(db: &PgPool, me: i64) -> DomainResult<u64> {
    let n = sqlx::query(
        "UPDATE messages SET unread = false, \
                read_at = COALESCE(read_at, now()) \
         WHERE receiver_id = $1 AND location = 1 AND unread \
           AND sender_id IS NOT NULL",
    )
    .bind(me)
    .execute(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected();
    Ok(n)
}
