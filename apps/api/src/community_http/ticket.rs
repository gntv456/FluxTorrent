//! 工单体系。
//! 从 community_http.rs 按域拆出。

use actix_web::{get, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

// ============ 工单体系（0078，U3D Ticket 口径，v3 §27-16） ============
// staffmessages 工单化：优先级/指派/四态流转，复用 STAFF_MESSAGE 权限与答复链路。
// 行结构与 SQL 住在 repo::staff_ticket（FRAME §2：H 层禁 SQL）。

/// 非法状态流转的校验文案（静态字面量：validation_i18n_guard 禁 format!
/// 动态串——具体从哪档到哪档对用户无操作价值，规则本身才是可读信息）。
const ILLEGAL_MOVE: &str =
    "非法状态流转：工单状态只能单向推进，关闭单仅可重开为处理中";

/// 工单列表（staff）：按状态过滤，优先级降序 + 新单在前。
/// 只列真用户咨询（permission IS NULL）——系统告警不进工单流转
/// （2026-12-22 分栏，见 staffbox.rs staff_messages 的 alerts 面）。
#[utoipa::path(
    get,
    path = "/api/v1/stafftickets",
    tag = "社区/联络",
    description = "我的工单列表（含状态流转）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）")))]
#[get("/stafftickets")]
pub(crate) async fn ticket_list(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<std::collections::HashMap<String, String>>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    let status: Option<i16> = q
        .get("status")
        .and_then(|s| s.parse::<i16>().ok())
        .filter(|s| (0..=3).contains(s));
    // IA v2.2：分页 + X-Total-Count（与 /staffmessages 同口径）；排序键固定
    // `ticket_status, priority DESC, id DESC`——分页对拍靠它稳定。
    let (offset, limit) = crate::dto::page_window(
        q.get("page")
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(1),
        q.get("per_page")
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(50),
    );
    // SQL 住 repo::staff_ticket（FRAME §2：H 层禁 SQL）
    let (rows, total) = crate::repo::staff_ticket_list::list_tickets(
        &state.repo.db,
        status,
        limit,
        offset,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let mut resp = ok(rows);
    resp.headers_mut().insert(
        actix_web::http::header::HeaderName::from_static("x-total-count"),
        actix_web::http::header::HeaderValue::from_str(&total.to_string())
            .map_err(|e| DomainError::Internal(e.into()))?,
    );
    Ok(resp)
}

/// P-14（P-5/P-6/P-9 同族第五只）：全 Option 写口无 deny_unknown_fields 时，
/// 拼错键被静默吞——实测带 `reply` 的载荷回 200 假成功，回复根本没落库
/// （答复正路在 /staffmessages/answer），版主以为已回复。拒未知键杜绝这类静默。
#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
struct TicketUpdateReq {
    id: i64,
    /// 0低 1中 2高 3紧急
    #[serde(default)]
    priority: Option<i16>,
    /// 0=新 1=处理中 2=已答复待确认 3=关闭
    #[serde(default)]
    ticket_status: Option<i16>,
    /// 指派给（用户名；空串=取消指派）
    #[serde(default)]
    assign: Option<String>,
}

/// 工单流转：改优先级/状态/指派（任意子集）。答复仍走既有 staff_answer（其顺带置 3）。
#[utoipa::path(
    post,
    path = "/api/v1/stafftickets/update",
    tag = "社区/联络",
    description = "追加工单回复。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/stafftickets/update")]
pub(crate) async fn ticket_update(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<TicketUpdateReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    if let Some(p) = body.priority {
        if !(0..=3).contains(&p) {
            return Err(DomainError::Validation("priority 需在 0-3".into()));
        }
    }
    if let Some(s) = body.ticket_status {
        if !(0..=3).contains(&s) {
            return Err(DomainError::Validation(
                "ticket_status 需在 0-3".into(),
            ));
        }
    }
    // 审计修复（P1）：工单状态机此前无任何流转约束——已答复/关闭的单可随意回 0，
    // "已答复"单永远停在"新"被置顶。流转规则收进 staff_write::legal_transition
    // （与写口同一处，规则与写法不再分叉）。且只对用户来信（permission IS NULL）
    // 生效——系统告警行不进工单状态机。
    let mut tx = state
        .repo
        .db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    if let Some(new_s) = body.ticket_status {
        let cur = crate::repo::staff_ticket::lock_status(&mut tx, body.id)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
        let Some(cur_s) = cur else {
            return Err(DomainError::Validation("工单不存在".into()));
        };
        if !super::staff_write::legal_transition(cur_s, new_s) {
            return Err(DomainError::Validation(ILLEGAL_MOVE.into()));
        }
        let n = crate::repo::staff_ticket::advance(
            &mut tx, body.id, new_s, auth.id, None,
        )
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        if n == 0 {
            // 锁后并发推进（同事务 FOR UPDATE 下理论不可达，留作兜底）
            return Err(DomainError::Validation(ILLEGAL_MOVE.into()));
        }
    }
    let assignee: Option<i64> = match &body.assign {
        Some(name) if !name.trim().is_empty() => {
            let uid =
                crate::repo::staff_ticket::assignee_uid(&mut tx, name.trim())
                    .await
                    .map_err(|e| DomainError::Internal(e.into()))?;
            let Some(uid) = uid else {
                return Err(DomainError::Validation(
                    "指派对象不存在或不是工作人员（class≥50）".into(),
                ));
            };
            // 三轮遗留：指派目标须严格低于操作者——此前任何 staff.message
            // 持有者可把工单指派给 93/99 制造骚扰
            crate::admin_http::guard::ensure_outranks(
                &state.repo.db,
                auth.class_id,
                uid,
            )
            .await?;
            Some(uid)
        }
        Some(_) => None, // 空串 = 清指派（置 NULL，见下方 clear_assign）
        None => {
            // 未传 assign = 不动：取当前值回写（COALESCE 不更新语义）
            crate::repo::staff_ticket::current_assignee(&mut tx, body.id)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?
        }
    };
    // 审计修复（P1）：assign="" 走 COALESCE($2, assigned_to) 会被 NULL 吞回当前值，
    // 注释宣称的「空串=取消指派」从未生效。显式空串时改用 SET assigned_to = NULL。
    // 本段只写 priority / assigned_to——状态两列只许 repo::staff_ticket 写。
    let clear_assign =
        matches!(body.assign.as_deref(), Some(s) if s.trim().is_empty());
    // rows_affected 口径与原实现一致：PG 的 UPDATE 只要匹配到行就计 1
    // （即使 COALESCE 后值未变），WHERE 带 permission IS NULL ⇒ 命中即
    // 「存在且是用户来信」。不要再叠一层「值有没有变」的判断——那会把
    // 空载荷 {id} 对存在的来信误判成 404（2026-12-22 API 断言抓到）。
    let n = crate::repo::staff_ticket::set_fields(
        &mut tx,
        body.id,
        body.priority,
        assignee,
        clear_assign,
    )
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let n_state = if body.ticket_status.is_some() { 1 } else { 0 };
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let n = n + n_state;
    if n == 0 {
        return Err(DomainError::NotFound(body.id));
    }
    state
        .repo
        .audit(Some(auth.id), "ticket_update", Some(body.id))
        .await;
    Ok(ok(serde_json::json!({ "id": body.id, "updated": n })))
}
