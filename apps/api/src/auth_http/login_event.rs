//! 登录事件落库的 H 层薄封装（密码登录与 passkey 登录共用）。
//! SQL 在 `repo::login_events`——本文件零 SQL（FRAME §2：H 层新文件不碰 sqlx）。

use std::sync::Arc;

use crate::repo::login_events::{record_login_event, LoginReason};
use crate::state::AppState;

pub(super) use crate::repo::login_events::LoginReason as Reason;

/// 客户端 IP 与 UA 的标准截取口径（风控证据：区分「同一人多设备」与
/// 「凭据泄露换客户端」）。两处登录口都用这两个值落 `login_events`。
pub(super) fn request_fingerprint(
    req: &actix_web::HttpRequest,
) -> (String, String) {
    let ip = crate::http::client_ip(req);
    let ua = req
        .headers()
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .chars()
        .take(300)
        .collect::<String>();
    (ip, ua)
}

/// 写一条登录事件（薄封装：把指纹与仓储接起来）。写失败不拦登录主链路。
pub(super) async fn record(
    state: &Arc<AppState>,
    user_id: Option<i64>,
    ip: &str,
    ua: &str,
    reason: Reason,
) {
    record_login_event(&state.repo.db, user_id, ip, ua, reason).await;
}
