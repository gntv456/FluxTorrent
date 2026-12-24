//! 私信信箱操作的 SQL 唯一居所（FRAME §2：H 层禁 sqlx）。
//!
//! 2026-12-23 IA v2.5 起新增的 SQL 落这里；`community_http/message_box.rs`
//! 里既有的 7 处是存量债（layer_baseline 收着，只许瘦不许胖），这次只把
//! **新加的**「整收件箱置已读」下沉，不顺手翻旧账。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 主收件箱的全部私信或全部通知置已读。
/// 会话 / 徽标 / 通知视图都把 `folder IS NULL` 当主收件箱（移入自建文件夹
/// 即离开主收件箱）；`markread all` 也必须同口径，不能顺手清掉文件夹里
/// 还没看过的信（2026-12-24 审查）。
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
           AND folder IS NULL",
    )
    .bind(me)
    .bind(notices)
    .execute(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected();
    Ok(n)
}
