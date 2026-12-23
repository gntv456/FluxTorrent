//! 工单追问（信箱重设计 0578）：来信人在自己的工单里追加提问。
//!
//! 规则在 community_http/staff_write.rs（`note_allowed_states` /
//! `note_can_reopen`），SQL 在 repo/staff_note.rs 与 repo/staff_ticket.rs
//! （状态回退走唯一写点 `reopen_on_note`），本件零 SQL。
//!
//! 流程（单事务）：
//!   ① 锁工单行 → 必须是本人、是用户来信、状态 ∈ {处理中, 待确认}
//!   ② 未答复追问数必须为 0（「未答复前只能追加 1 条」）
//!   ③ 写追问
//!   ④ 若当前是「待确认」⇒ 回退到「处理中」（重新进值班员待答复队列）
//!
//! 不发私信：追问只在工单内流转，员工靠 badges.staff.staffbox 感知
//! （与「答复会私信来信人」对称——答复是对外结果，追问是对内补充）。

use actix_web::{get, post, web, HttpRequest, HttpResponse, Responder};
use serde::Deserialize;
use utoipa::ToSchema;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// 单条追问上限（字）。新建工单正文的 一半——追问是补充，不是另起一封。
pub(crate) const NOTE_MAX_CHARS: usize = 2000;

#[derive(Deserialize, ToSchema)]
pub struct NoteReq {
    pub id: i64,
    pub body: String,
}

/// 追问写入后的回执：前端据此更新行内徽标与状态胶囊。
#[derive(serde::Serialize, ToSchema)]
pub struct NoteReceipt {
    pub id: i64,
    pub note_id: i64,
    /// 追问后的工单状态（1 = 处理中；原本就是处理中时不变）
    pub ticket_status: i16,
}

#[utoipa::path(
    post,
    path = "/api/v1/me/staffmessages/note",
    tag = "社区/联络",
    request_body = NoteReq,
    description = "在自己的工单里追问。仅「处理中」「已答复待确认」两态可追问；未答复前只能追加 1 条；追问后「待确认」回到「处理中」。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/me/staffmessages/note")]
pub(crate) async fn my_ticket_note(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<NoteReq>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let text = body.body.trim();
    if text.is_empty() {
        return Err(DomainError::Validation("追问内容不能为空".into()));
    }
    if text.chars().count() > NOTE_MAX_CHARS {
        return Err(DomainError::Validation(format!(
            "追问最长 {NOTE_MAX_CHARS} 字"
        )));
    }
    let mut tx = state
        .repo
        .db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // ① 锁行并取状态 + 归属。permission IS NULL 把系统告警行挡在外面。
    let row = crate::repo::staff_note::lock_ticket(&mut tx, body.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((owner, status)) = row else {
        return Err(DomainError::NotFound(body.id));
    };
    if owner != auth.id {
        // 不说「这不是你的单」——避免用工单 id 枚举别人的单是否存在
        return Err(DomainError::NotFound(body.id));
    }
    if !super::staff_write::note_allowed_states(status) {
        return Err(DomainError::Validation(
            "当前状态不能追问：新工单请等待管理组接单，已关闭的工单请新建"
                .into(),
        ));
    }
    // ② 未答复追问必须为 0
    let pending =
        crate::repo::staff_note::unanswered_n(&mut tx, body.id)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    if pending > 0 {
        return Err(DomainError::Validation(
            "上一条追问管理组还没有答复，请等待答复后再追问".into(),
        ));
    }
    // ③ 写追问
    let note_id = crate::repo::staff_note::insert(
        &mut tx, body.id, auth.id, text,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // ④ 待确认 → 处理中（处理中的单不动）
    let new_status = if super::staff_write::note_can_reopen(status) {
        let n = crate::repo::staff_ticket::reopen_on_note(
            &mut tx, body.id, auth.id,
        )
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        if n == 0 {
            // 行已 FOR UPDATE 锁住，理论不可达；留作兜底，宁可回滚
            return Err(DomainError::Validation(
                "工单状态已变化，请刷新后重试".into(),
            ));
        }
        super::staff_write::PROGRESS
    } else {
        status
    };
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    state
        .repo
        .audit(Some(auth.id), "staffmsg.note.add", Some(body.id))
        .await;
    Ok(ok(NoteReceipt {
        id: body.id,
        note_id,
        ticket_status: new_status,
    }))
}

/// 一张工单的往来时间线（来信人本人视角）：追问按时间升序。
#[utoipa::path(
    get,
    path = "/api/v1/me/staffmessages/notes",
    tag = "社区/联络",
    params(("id" = i64, Query, description = "工单 id")),
    description = "我的某张工单的全部追问（按时间升序）。只能读自己的工单。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 404, description = "工单不存在或非本人（code 2004）")))]
#[get("/me/staffmessages/notes")]
pub(crate) async fn my_ticket_notes(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: web::Query<NotesQuery>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    if !crate::repo::staff_note::owned_by(&state.repo.db, q.id, auth.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
    {
        return Err(DomainError::NotFound(q.id));
    }
    let rows = crate::repo::staff_note::list_for_ticket(
        &state.repo.db, q.id,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(rows))
}

/// 员工视角的追问时间线：值班员点开被追问的单，要看到用户追问了什么
/// （2026-12-23 自审抓到：列表有「用户追问后」徽标，点进去却只有最新
/// 答复——追问正文读不到，徽标就成了空指针）。需 staff.message 权。
#[utoipa::path(
    get,
    path = "/api/v1/staffmessages/notes",
    tag = "社区/联络",
    params(("id" = i64, Query, description = "工单 id")),
    description = "某张用户来信工单的全部追问（需 staff 权）。告警行不可读。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "无权限（code 2003）"),
        (status = 404, description = "工单不存在或非用户来信（code 2004）")))]
#[get("/staffmessages/notes")]
pub(crate) async fn staff_ticket_notes(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: web::Query<NotesQuery>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    if !crate::repo::staff_note::is_user_mail(&state.repo.db, q.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
    {
        return Err(DomainError::NotFound(q.id));
    }
    let rows = crate::repo::staff_note::list_for_ticket(
        &state.repo.db, q.id,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(rows))
}

#[derive(Deserialize)]
pub struct NotesQuery {
    pub id: i64,
}
