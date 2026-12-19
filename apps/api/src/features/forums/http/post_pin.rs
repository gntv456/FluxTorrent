//! 回帖置顶（0542）：楼主或版主把某条回帖钉在本主题回帖段顶部。
//! 单主题互斥：置顶新楼时同事务清掉旧置顶（一主题最多一个置顶楼）。
//! 首楼（楼主正文）不参与——它本就独立成卡，置顶语义只针对回帖段。

use actix_web::{delete, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use super::post_ctx::post_context;
use super::*;
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// 置顶请求体（P-5 同族：deny_unknown_fields 防键名拼错静默零动作）
#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct PostPinReq {
    /// 缺省 true；显式传 false 等价 DELETE（同一端点两个动作都能表达）
    #[serde(default)]
    pinned: Option<bool>,
}

/// 校验 + 收敛置顶权：楼主（主题作者）或本版版主。
/// 返回 (topic_id, forum_id, 主题作者 id)；帖子不存在 → 404。
async fn pin_allowed(
    db: &sqlx::PgPool,
    auth_id: i64,
    auth_class: i32,
    pid: i64,
) -> DomainResult<(i64, i64)> {
    let Some((tid, fid, _author)) = post_context(db, pid).await? else {
        return Err(DomainError::NotFound(pid));
    };
    // 首楼不可置顶（本就独立成卡，置顶语义只针对回帖段）
    let first: Option<i64> = sqlx::query_scalar(
        "SELECT min(id) FROM posts WHERE topic_id = $1 AND root_id IS NULL",
    )
    .bind(tid)
    .fetch_one(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if first == Some(pid) {
        return Err(DomainError::Validation("首楼无需置顶".into()));
    }
    let is_op: bool =
        sqlx::query_scalar("SELECT user_id = $2 FROM topics WHERE id = $1")
            .bind(tid)
            .bind(auth_id)
            .fetch_one(db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let perm = super::forum_access(db, auth_id, auth_class, fid).await?;
    if !is_op && !perm.can_mod {
        return Err(DomainError::Forbidden);
    }
    Ok((tid, fid))
}

#[utoipa::path(
    post,
    path = "/api/v1/forums/posts/{id}/pin",
    tag = "社区/论坛",
    description = "楼主/版主置顶一条回帖（单主题互斥，自动顶掉旧置顶）。",
    params(("id" = i64, description = "回帖 id")),
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "非楼主且非版主（code 2003）"),
        (status = 422, description = "首楼不可置顶（code 1002）")))]
#[post("/forums/posts/{id}/pin")]
pub(crate) async fn post_pin(
    req: HttpRequest,
    path: web::Path<i64>,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<PostPinReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let pid = path.into_inner();
    let pinned = body.pinned.unwrap_or(true);
    let (tid, _fid) =
        pin_allowed(&state.repo.db, auth.id, auth.class_id, pid).await?;
    // 互斥收敛：单事务先清本主题旧置顶再落新置顶（pinned=false 时只清不落）
    let mut tx = state
        .repo
        .db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    sqlx::query(
        "UPDATE posts SET pinned = FALSE WHERE topic_id = $1 AND pinned",
    )
    .bind(tid)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if pinned {
        sqlx::query("UPDATE posts SET pinned = TRUE WHERE id = $1")
            .bind(pid)
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    }
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    state
        .repo
        .audit(Some(auth.id), "forum.post_pin", Some(tid))
        .await;
    Ok(ok(serde_json::json!({ "pinned": pinned, "post_id": pid })))
}

/// 取消置顶（DELETE 同路径）：语义更直白，给操作菜单第二次确认用。
#[utoipa::path(
    delete,
    path = "/api/v1/forums/posts/{id}/pin",
    tag = "社区/论坛",
    description = "取消回帖置顶（楼主/版主）。",
    params(("id" = i64, description = "回帖 id")),
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）"),
        (status = 403, description = "非楼主且非版主（code 2003）")))]
#[delete("/forums/posts/{id}/pin")]
pub(crate) async fn post_unpin(
    req: HttpRequest,
    path: web::Path<i64>,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let pid = path.into_inner();
    // 与置顶同一道闸（安全加固 V-04）：旧实现这里只做了 require_auth 就直接
    // UPDATE，任何登录用户都能取消全站任意帖子的置顶——包括自己无权查看的
    // 版块；接口注释写着「楼主/版主」，实现漏了。pin_allowed 负责：帖子存在
    // /非首楼/楼主或本版版主，不满足即 403/404。
    let (tid, _fid) =
        pin_allowed(&state.repo.db, auth.id, auth.class_id, pid).await?;
    // 取消只认「本主题当前置顶楼」：清别的楼是 404（幂等无害）
    let n =
        sqlx::query("UPDATE posts SET pinned = FALSE WHERE id = $1 AND pinned")
            .bind(pid)
            .execute(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?
            .rows_affected();
    if n > 0 {
        state
            .repo
            .audit(Some(auth.id), "forum.post_unpin", Some(tid))
            .await;
    }
    Ok(ok(serde_json::json!({ "pinned": false, "post_id": pid })))
}
