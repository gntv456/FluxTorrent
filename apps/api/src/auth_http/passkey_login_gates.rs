//! passkey 登录的签发前闸门——从 passkey_login.rs 抽出（安全加固 U-03）。
//!
//! 验签通过只证明「持有凭证」。密码登录（login.rs）在签发 JWT 之前还有
//! 两道账号状态闸门：休眠/归档、邮箱未激活。旧实现验签后直接签发，被标记
//! 休眠或邮箱未激活的账号只要绑过 passkey 就能绕过闸门登录——密码那条路
//! 会拒，这里不拒，闸门等于只拦了一半。这里补齐，顺序与文案与密码登录一致。
//! SQL 在 `repo::login_events`——本文件零 SQL（FRAME §2）。

use actix_web::{web, HttpRequest};
use std::sync::Arc;

use crate::errors::DomainError;
use crate::state::AppState;

use super::login_event::{record, request_fingerprint, Reason};

/// 账号状态闸门：休眠/归档 → 邮箱激活。放行返回 `Ok(())`；拦下时已落
/// `login_events`（reason 3 / 5，与密码登录同口径）并返回给前端的错误。
pub(super) async fn pre_issue_gates(
    state: &web::Data<Arc<AppState>>,
    req: &HttpRequest,
    user_id: i64,
) -> Result<(), DomainError> {
    let (ip, ua) = request_fingerprint(req);
    let (dormant_at, archived) =
        crate::repo::login_events::dormant_flags(&state.repo.db, user_id)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    if dormant_at.is_some() {
        record(state, Some(user_id), &ip, &ua, Reason::Dormant).await;
        // 0228 三档：归档档给出更明确文案（数据仍在，管理组可解档）
        return Err(if archived {
            DomainError::Validation(
                "账号因长期不活跃已被归档，请通过『联系我们』附上用户名申请解档"
                    .into(),
            )
        } else {
            DomainError::Validation(
                "账号因长期未登录已被停用，请通过『联系我们』附上用户名申请恢复"
                    .into(),
            )
        });
    }
    if let Some(e) = super::email_verify::guard_login(state, user_id).await {
        record(state, Some(user_id), &ip, &ua, Reason::EmailUnverified).await;
        return Err(e);
    }
    Ok(())
}
