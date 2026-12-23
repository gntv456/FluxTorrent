//! M16 咨询工作台（contactstaff → staffbox）。
//! 从 community_http.rs 按域拆出。

use actix_web::{get, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

// ============ 咨询工作台（contactstaff → staffbox.php 口径） ============

#[derive(Deserialize, utoipa::ToSchema)]
struct ContactReq {
    subject: String,
    body: String,
}

/// 用户提交咨询（takecontact.php 口径：写 staffmessages；普通用户 60s 防刷）
#[utoipa::path(
    post,
    path = "/api/v1/contactstaff",
    tag = "社区/联络",
    description = "发起工单（联络管理组）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[post("/contactstaff")]
pub(crate) async fn contact_staff(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<ContactReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    if auth.class_id < 90 {
        let last: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
            "SELECT last_sent_at FROM message_flood WHERE user_id = $1",
        )
        .bind(auth.id)
        .fetch_optional(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
        .flatten();
        if let Some(t) = last {
            if (chrono::Utc::now() - t).num_seconds() < 60 {
                return Err(DomainError::Validation(
                    "发送过于频繁，请 1 分钟后再试".into(),
                ));
            }
        }
    }
    if body.subject.trim().is_empty() || body.body.trim().is_empty() {
        return Err(DomainError::Validation("主题与正文不能为空".into()));
    }
    // 审计修复（P-467）：主题上限与界面 maxLength=100 同一枚数；
    // 正文界面没给上限，不替站长拍数（进闸门待收口台账）。
    if body.subject.chars().count() > 100 {
        return Err(DomainError::Validation("主题最长 100 字".into()));
    }
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO staffmessages (user_id, subject, body) VALUES \
         ($1, $2, $3) RETURNING id",
    )
    .bind(auth.id)
    .bind(body.subject.trim())
    .bind(body.body.trim())
    .fetch_one(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    sqlx::query(
        "INSERT INTO message_flood (user_id, last_sent_at) VALUES ($1, now()) \
                 ON CONFLICT (user_id) DO UPDATE SET last_sent_at = now()",
    )
    .bind(auth.id)
    .execute(&state.repo.db)
    .await
    .ok();
    Ok(ok(serde_json::json!({ "id": id })))
}

/// 咨询列表（staffbox.php）：全量给 staff（≥90）；permission 标签按标签名分流——
/// 与 NP 的权限位映射不同，这里简化为「全员可见普通咨询 + 带 permission 标签的定向分流
/// 也全员可见」，保留字段供未来按权限位过滤。
#[utoipa::path(
    get,
    path = "/api/v1/staffmessages",
    tag = "社区/联络",
    description = "管理组信箱（需 staff 权）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）")))]
#[get("/staffmessages")]
pub(crate) async fn staff_messages(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<StaffMsgQuery>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::STAFF_MESSAGE,
    )
    .await?;
    // answered 解析：0/1/true/false → Option<i32>（非法值按未过滤处理，不再裸 400）
    let answered_all = q.answered.as_deref().is_some_and(|v| v == "all");
    let answered_i: Option<i32> = q.answered.as_deref().and_then(|v| match v {
        "0" | "false" => Some(0),
        "1" | "true" => Some(1),
        _ => v.parse::<i32>().ok().filter(|n| (0..=1).contains(n)),
    });
    // 2026-12-22 分栏：咨询工作台只列真用户咨询（permission IS NULL）；
    // alerts=1 单列系统告警（permission 非空：staff_alert 自动告警等）。
    // 此前两者混排，8500+ 条自动告警把真实咨询挤出 LIMIT 100。
    //
    // IA v2.2（2026-12-22）口径：
    //   · 咨询面：`answered` 缺省 = 不过滤（前端两子页签各自传 0/1）。
    //   · 告警面：**缺省只看待处理**（answered=0）；`answered=1` 看归档；
    //     `answered=all` 看全部。于是 `staff.alerts` 角标 == 缺省 total。
    //   · 分页：`per_page`(1..=100，缺省 50) / `page`；`X-Total-Count` 头给
    //     同过滤条件的全表 count——列表仍是数组（既有 4 个脚本/3 个组件
    //     零改动），角标与页码靠 total，不再拿 rows.length 当总数。
    let alerts = q.alerts.as_deref().is_some_and(|v| v == "1" || v == "true");
    let (offset, limit) = crate::dto::page_window(
        q.page
            .as_deref()
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(1),
        q.per_page
            .as_deref()
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(50),
    );
    let answered_i = if alerts && !answered_all {
        Some(answered_i.unwrap_or(0))
    } else {
        answered_i
    };
    // SQL 住 repo::staff_ticket_list（FRAME §2：H 层禁 SQL）；total 与 rows
    // 同 WHERE。`cat` 只对告警面有意义（0577 alert_category）；拼错的 cat
    // 由 repo 白名单回落为「不过滤」——与 answered 非法值同口径，不 400。
    // IA v2.3（合并页签）：用户来信面按工单状态过滤 `status=0..3`
    // （与 /stafftickets 的 status 同义）。前端「用户来信」的子筛选是
    // 「待答复(0+1) / 待确认(2) / 已关闭(3)」，其中「待答复」是两态
    // 合集——单值参数表达不了，所以另给 `open=1`（ticket_status IN (0,1)）。
    // 两者互斥：open 优先。告警面忽略两者。
    let open =
        !alerts && q.open.as_deref().is_some_and(|v| v == "1" || v == "true");
    let status: Option<i16> = if alerts || open {
        None
    } else {
        q.status
            .as_deref()
            .and_then(|v| v.parse::<i16>().ok())
            .filter(|n| (0..=3).contains(n))
    };
    let (rows, total, facets) =
        crate::repo::staff_ticket_list::list_staffmessages_faceted(
            &state.repo.db,
            alerts,
            answered_i,
            q.cat.as_deref(),
            status,
            open,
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
    // facets 走响应头而非 body（body 仍是数组：既有消费者零改动）。
    // 形如 `cheat:109,infra:57`；HTTP 头只允许 ASCII，类名全是 ASCII。
    if !facets.is_empty() {
        let f: Vec<String> = facets
            .iter()
            .map(|c| format!("{}:{}", c.cat, c.n))
            .collect();
        if let Ok(v) =
            actix_web::http::header::HeaderValue::from_str(&f.join(","))
        {
            resp.headers_mut().insert(
                actix_web::http::header::HeaderName::from_static("x-facets"),
                v,
            );
        }
    }
    Ok(resp)
}

#[derive(Deserialize)]
struct StaffMsgQuery {
    /// 审计修复（P2 信封）：serde 对 ?answered=false 直接反序列化报裸文本 400（击穿
    /// JSON 信封）。改为 String 自行解析，支持 0/1/true/false 四种形态；
    /// 告警面另认 `all`。
    answered: Option<String>,
    /// alerts=1 → 系统告警面（permission 非空）；缺省 = 真用户咨询面。
    alerts: Option<String>,
    /// 分页（IA v2.2）：per_page 1..=100 缺省 50；page 缺省 1。
    per_page: Option<String>,
    page: Option<String>,
    /// 告警分类（0577 alert_category）：cheat/traffic/infra/torrent/
    /// security/other；只对 alerts=1 生效。
    cat: Option<String>,
    /// IA v2.3：用户来信面按工单状态过滤（0..3，与 /stafftickets 同义）。
    status: Option<String>,
    /// IA v2.3：用户来信面只看「待答复」（ticket_status IN (0,1)）；
    /// 与 status 互斥，open 优先。
    open: Option<String>,
}

/// 我的工单（用户侧，审计修复 P1）：普通用户此前看不到自己提交的咨询进度——
/// contactstaff 提交后只能等 PM，状态 2（已答复待确认）也无法自行确认关闭。
/// 仅返回本人提交的记录（staff 视角走 /stafftickets）。
#[derive(sqlx::FromRow, serde::Serialize)]
struct MyTicketRow {
    id: i64,
    subject: String,
    body: String,
    ticket_status: i16,
    priority: i16,
    answer: Option<String>,
    answered_at: Option<chrono::DateTime<chrono::Utc>>,
    created_at: chrono::DateTime<chrono::Utc>,
}

#[utoipa::path(
    get,
    path = "/api/v1/me/staffmessages",
    tag = "社区/联络",
    description = "我发给管理组的消息。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）")))]
#[get("/me/staffmessages")]
pub(crate) async fn my_staff_messages(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let rows: Vec<MyTicketRow> = sqlx::query_as(
        "SELECT id, subject, body, ticket_status, priority, answer, answered_at, created_at \
         FROM staffmessages WHERE user_id = $1 AND permission IS NULL \
         ORDER BY id DESC LIMIT 50",
    )
    .bind(auth.id)
    .fetch_all(&state.repo.db)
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
