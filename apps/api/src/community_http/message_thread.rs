//! M16 私信会话读取（threads / with）—— IA v2.5，2026-12-23。
//!
//! 会员私信此前只有「单条平铺」：收件箱一信一行，回复另开写弹窗；与管理
//! 组回信（已是会话 + 时间线）口径不一。这里把 `repo::staff_pm` 的会话聚合
//! 开给所有用户：列表按对方聚合，展开看完整往来。
//!
//! 私信按最近活动排序；已发送只取我发过消息的会话。
//! SQL 在 `repo::staff_pm::pm_threads` / `pm_with`（FRAME §2：H 层禁 sqlx）。

use actix_web::{get, web, HttpRequest, Responder};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::DomainResult;
use crate::http::require_auth;
use crate::state::AppState;

/// 会话列表每页上限。会话数远小于消息数（一个人不会同时跟几百人聊），
/// 100 够用；不做 offset 翻页——真到了这个量级该做的是搜索而不是翻页。
const THREADS_MAX: i64 = 100;

#[derive(Deserialize, Default)]
#[serde(default)]
struct ThreadsQuery {
    limit: Option<i64>,
    /// 会话列表翻页：会话数可以超过一页（2026-12-24 审查：root 220 个）。
    offset: Option<i64>,
    /// 发件箱视图：在 LIMIT 之前过滤掉纯收件会话。
    sent_only: bool,
}

#[derive(Deserialize)]
struct WithQuery {
    /// 对方用户 id
    other: i64,
    limit: Option<i64>,
    /// 跳过最新多少条（翻页看更早往来；不传 = 0）。
    offset: Option<i64>,
}

/// 我的私信会话列表（按对方聚合，最近活动在前）。
#[utoipa::path(
    get,
    path = "/api/v1/messages/threads",
    tag = "社区/消息",
    description = "私信会话列表（按对方聚合；只含我这一端可见的消息）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[get("/messages/threads")]
pub(crate) async fn message_threads(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<ThreadsQuery>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let limit = q.limit.unwrap_or(THREADS_MAX).clamp(1, THREADS_MAX);
    let offset = q.offset.unwrap_or(0).max(0);
    let rows = crate::repo::staff_pm::pm_threads(
        &state.repo.db,
        auth.id,
        limit,
        false,
        auth.class_id >= 90,
        q.sent_only,
        offset,
    )
    .await?;
    Ok(ok(rows))
}

/// 我与某人的往来消息（展开一个会话），最新在前。
#[utoipa::path(
    get,
    path = "/api/v1/messages/with",
    tag = "社区/消息",
    description = "与某位用户的私信往来（最新在前；只含我这一端可见的消息）。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 422, description = "参数校验失败（code 1002）")))]
#[get("/messages/with")]
pub(crate) async fn message_with(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<WithQuery>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let limit = q.limit.unwrap_or(200).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let rows = crate::repo::staff_pm::pm_with(
        &state.repo.db,
        auth.id,
        q.other,
        limit,
        offset,
        false,
    )
    .await?;
    Ok(ok(rows))
}
