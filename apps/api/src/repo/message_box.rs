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

/// 主收件箱未读数（SSE 角标 + /me）。
/// 谓词与 /me（auth_http/me.rs 的 unread 查询）一字不差——
/// `unread + location=1 + folder IS NULL`（角标数字必须等于点进主收件箱
/// 看到的条数，两处口径分叉会在同一屏上出现两个「未读数」）。
/// 2026-12-30 从 community_http/message_stream.rs 下沉：该文件 H 层
/// 存量 5 处 sqlx，IA v2.7 加员工待办计数时一并把这条挪出来，基线 5→3。
pub async fn unread_inbox(db: &PgPool, uid: i64) -> i64 {
    sqlx::query_scalar(
        "SELECT count(*) FROM messages WHERE receiver_id = $1 AND \
         unread = true AND location = 1 AND folder IS NULL \
         AND (sender_id IS DISTINCT FROM receiver_id \
              OR kind IS NOT NULL)",
    )
    .bind(uid)
    .fetch_one(db)
    .await
    .unwrap_or(0)
}
