//! 管理端鉴权守卫：staff 门槛 + 等级护栏。

use actix_web::{web, HttpRequest};

use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// staff 门槛守卫。`pub(crate)`：2026-12-18 模块化重组（批四）后券的后台读口
/// （`features/vouchers/http/user_vouchers.rs`）从本目录搬走，仍要用它；
/// `pub(super)` 只对本目录可见，放宽到 crate 内（对 crate 外仍不可见）。
pub(crate) async fn staff(
    req: &HttpRequest,
    state: &web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<crate::http::AuthUser> {
    let auth = require_auth(req, state).await?;
    crate::authz::require_perm(&state, &auth, crate::authz::perm::STAFF_PANEL)
        .await?;
    Ok(auth)
}

/// 职能角色守卫（2026-12-07 各组权限实测缺口）：只判指定权限键，**不**前置
/// `staff.panel`。
///
/// 为什么需要它：`staff.panel` 只授 class/90，而职能角色（如 forum_mod）
/// 是挂在 class 1 用户上的 role 授权——`staff()` + `require_perm(X)` 的双闸
/// 里，第一道就把角色用户挡死，角色自带的 `forums.manage` 永远走不到
/// （实测 forum_mod 读 /admin/forums 得 403）。职能角色的端点用这个。
pub(super) async fn staff_perm(
    req: &HttpRequest,
    state: &web::Data<std::sync::Arc<AppState>>,
    perm: &str,
) -> DomainResult<crate::http::AuthUser> {
    let auth = require_auth(req, state).await?;
    crate::authz::require_perm(&state, &auth, perm).await?;
    Ok(auth)
}

/// 版块管理守卫：`forums.manage` 持有者即可（class/93 与 role/forum_mod）。
pub(super) async fn forum_staff(
    req: &HttpRequest,
    state: &web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<crate::http::AuthUser> {
    staff_perm(req, state, crate::authz::perm::FORUMS_MANAGE).await
}

/// 权限护栏（NexusPHP checkPermission 口径）：操作者等级须**严格大于**目标用户。
///
/// 用于所有会修改目标用户的端点。此前 status / flags / adjust 仅有 staff(>=90) 守卫，
/// 导致总版主(93) 可封禁、挂起、扣减管理员(94) / 主管(95) / 站长(99) 的数据。
pub(crate) async fn ensure_outranks(
    db: &sqlx::PgPool,
    actor_class: i32,
    target_user_id: i64,
) -> DomainResult<()> {
    let target_class: Option<i32> =
        sqlx::query_scalar("SELECT class_id FROM users WHERE id = $1")
            .bind(target_user_id)
            .fetch_optional(db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let tc = target_class.ok_or(DomainError::NotFound(target_user_id))?;
    if actor_class <= tc {
        return Err(DomainError::Forbidden);
    }
    Ok(())
}

/// 改档口的字典校验：`users.class_id` 有 FK 指向 `user_classes`，而档位号
/// 是**不连续**的（0..12、20、91..95、98、99 —— 没有 90/13..19/96/97）。
/// 批四十三实测 `class_id=90` 直接撞外键 ⇒ 后台报 500「内部错误」，操作者
/// 以为面板坏了；单人改档与批量改档两处同病，判据收在这一处。
pub(crate) async fn ensure_class_exists(
    db: &sqlx::PgPool,
    class_id: i32,
) -> DomainResult<()> {
    let known: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM user_classes WHERE id = $1)",
    )
    .bind(class_id)
    .fetch_one(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if !known {
        return Err(DomainError::Validation(format!(
            "等级 {class_id} 不在等级字典里（改档只能用 user_classes 里已有的档位）"
        )));
    }
    Ok(())
}
