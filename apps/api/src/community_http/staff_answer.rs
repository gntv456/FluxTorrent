//! M16 咨询答复与处理（staff answer/mark/delete）。
//! 从 community_http.rs 按域拆出。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

#[derive(Deserialize, utoipa::ToSchema)]
struct AnswerReq {
    id: i64,
    answer: String,
}

/// 答复（takeanswer 口径）：给来信人发一条私信 + 答复原文回写 staffmessages + 置已答复
#[utoipa::path(
    post,
    path = "/api/v1/staffmessages/answer",
    tag = "社区/联络",
    description = "管理组回信（需 staff 权）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/staffmessages/answer")]
pub(crate) async fn staff_answer(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<AnswerReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    if body.answer.trim().is_empty() {
        return Err(DomainError::Validation("答复内容不能为空".into()));
    }
    let orig: Option<(i64, String)> = sqlx::query_as(
        "SELECT user_id, \
         subject FROM staffmessages WHERE id = $1 AND answered = 0 \
         AND ticket_status < 3 AND permission IS NULL",
    )
    .bind(body.id)
    .fetch_optional(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((uid, subject)) = orig else {
        return Err(DomainError::Validation("来信不存在或已答复".into()));
    };
    let mut tx = state
        .repo
        .db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // ① 给用户发私信（staff 直发，不走接收限制/防刷）
    sqlx::query(
        "INSERT INTO messages (sender_id, receiver_id, subject, body, location, saved, unread) \
         VALUES ($1, $2, $3, $4, 1, 1, true)",
    )
    .bind(auth.id)
    .bind(uid)
    .bind(format!("Re: {}", subject))
    .bind(body.answer.trim())
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // ② 回写答复原文 + 状态：走唯一写口（staff_write::advance），答复即
    // 推进到 2=已答复待确认；answered 由目标状态派生，不再各写各的 CASE。
    // 事务内若并发已把状态推走（0 行），整笔回滚——PM 不会发给一个已被
    // 别人答过的单。
    let n = crate::repo::staff_ticket::advance(
        &mut tx,
        body.id,
        super::staff_write::ANSWERED,
        auth.id,
        Some(body.answer.trim()),
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if n == 0 {
        return Err(DomainError::Validation("来信不存在或已答复".into()));
    }
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    state
        .repo
        .audit(Some(auth.id), "staffmsg_answer", Some(body.id))
        .await;
    Ok(ok(serde_json::json!({ "answered": true })))
}

#[derive(Deserialize, utoipa::ToSchema)]
struct StaffMsgActionReq {
    ids: Vec<i64>,
}

/// 批量标记已答复
#[utoipa::path(
    post,
    path = "/api/v1/staffmessages/mark",
    tag = "社区/联络",
    description = "标记管理组消息状态（需 staff 权）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "非 staff（code 2003）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/staffmessages/mark")]
pub(crate) async fn staff_mark(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<StaffMsgActionReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    // 批量标记 = 推进到 2（已答复待确认）：走唯一写口。告警行 id 混进
    // ids 时由 WHERE permission IS NULL 静默跳过（不把系统告警当工单推进）。
    let n = crate::repo::staff_ticket::advance_many(
        &state.repo.db,
        &body.ids,
        super::staff_write::ANSWERED,
        auth.id,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 三轮遗留：批量标记/删除是管理动作但零审计（删除是物理 DELETE）
    if n > 0 {
        state.repo.audit(Some(auth.id), "staffmsg_mark", None).await;
    }
    Ok(ok(serde_json::json!({ "marked": n })))
}

/// 删除来信（单条/批量）
#[utoipa::path(
    post,
    path = "/api/v1/staffmessages/delete",
    tag = "社区/联络",
    description = "删除管理组消息（需 staff 权）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "非 staff（code 2003）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/staffmessages/delete")]
pub(crate) async fn staff_delete(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<StaffMsgActionReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    let n = sqlx::query("DELETE FROM staffmessages WHERE id = ANY($1)")
        .bind(&body.ids)
        .execute(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
        .rows_affected();
    // 三轮遗留：物理删除管理组工单来信必须留痕
    if n > 0 {
        state
            .repo
            .audit(Some(auth.id), "staffmsg_delete", None)
            .await;
    }
    Ok(ok(serde_json::json!({ "deleted": n })))
}

/// 批量归档系统告警（IA v2.3）：`/staffmessages/mark` 对告警行按设计
/// 静默跳过（WHERE permission IS NULL，不把告警当工单推进），告警面
/// 此前因此没有任何批量动作。归档 = 看过了（answered → 1），不删记录。
/// 只碰告警行：来信 id 混进来时静默跳过（写口 WHERE 守卫）。
#[utoipa::path(
    post,
    path = "/api/v1/staffmessages/alerts/archive",
    tag = "社区/联络",
    description = "批量归档系统告警（需 staff 权；只动告警行，不删记录）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "非 staff（code 2003）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/staffmessages/alerts/archive")]
pub(crate) async fn staff_alerts_archive(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<StaffMsgActionReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    let n = crate::repo::staff_ticket::archive_alerts_many(
        &state.repo.db,
        &body.ids,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if n > 0 {
        state
            .repo
            .audit(Some(auth.id), "staffmsg.alerts.archive", None)
            .await;
    }
    Ok(ok(serde_json::json!({ "archived": n })))
}
