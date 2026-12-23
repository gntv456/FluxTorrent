//! 我的工单（来信人视角）：列表 / 确认关闭 / 追问。
//!
//! 2026-12-23 信箱重设计：从 community_http/staffbox.rs 按域拆出——那件
//! 是「用户来信提交 + 值班员队列」，本件是「我自己提的单怎么看、怎么
//! 追」。拆出的直接原因是 0578 追问让列表行多带两列，staffbox.rs 305 行
//! 超 300 门；按域归位后两件各守各的。
//!
//! 列表行随带 `note_pending`（未答复追问数）与 `note_n`（追问总数）：
//! 前端据前者决定能不能追问（>0 不能），据后者画「追问 N」徽标。
//! 时间线正文不随列表走，点开时调 /me/staffmessages/notes。

use actix_web::{get, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

#[utoipa::path(
    get,
    path = "/api/v1/me/staffmessages",
    tag = "社区/联络",
    description = "我发给管理组的消息（随带未答复追问数与追问总数）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）")))]
#[get("/me/staffmessages")]
pub(crate) async fn my_staff_messages(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let rows = crate::repo::staff_note::my_tickets(&state.repo.db, auth.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(rows))
}

/// 用户确认关闭工单（2 已答复待确认 → 3 关闭，闭环补全）：仅来信人本人可关。
#[derive(Deserialize, utoipa::ToSchema)]
struct TicketConfirmReq {
    id: i64,
}

#[utoipa::path(
    post,
    path = "/api/v1/me/staffmessages/confirm",
    tag = "社区/联络",
    description = "确认管理组消息已读。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/me/staffmessages/confirm")]
pub(crate) async fn my_ticket_confirm(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<TicketConfirmReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let n = crate::repo::staff_ticket::confirm_close(
        &state.repo.db,
        body.id,
        auth.id,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if n == 0 {
        return Err(DomainError::Validation(
            "工单不存在、非本人或尚未答复（仅已答复待确认的工单可确认关闭）"
                .into(),
        ));
    }
    Ok(ok(serde_json::json!({ "id": body.id, "ticket_status": 3 })))
}
