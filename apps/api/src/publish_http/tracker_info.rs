//! 发布页「制种提示」：本人 Tracker announce（含 passkey）。
//! 组装复用 `download_tiers::announce_tiers`（与 .torrent 下载同一口径），
//! 防止前端/后端各自拼 URL 产生漂移。

use actix_web::{get, web, HttpRequest, Responder};

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// 把本域路由挂到 v1 scope（http/mod.rs 行数门禁：由 mount 点收口）。
pub(crate) fn mount_tracker(scope: actix_web::Scope) -> actix_web::Scope {
    scope.service(tracker_info)
}

/// GET /tracker-info：本人可用的 Tracker announce 与回退地址。
/// 凭据类响应（含长期 passkey）禁中间层缓存，同 /rss-info 口径。
#[get("/tracker-info")]
pub(crate) async fn tracker_info(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let passkey: String =
        sqlx::query_scalar("SELECT passkey FROM users WHERE id = $1")
            .bind(auth.id)
            .fetch_one(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let (announce, fallbacks) =
        super::download_tiers::announce_tiers(&state, &passkey).await;
    Ok(crate::openapi_http::no_store(ok(serde_json::json!({
        "announce": announce,
        "fallbacks": fallbacks,
    }))))
}
