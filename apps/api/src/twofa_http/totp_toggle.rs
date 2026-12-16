//! TOTP 启用 / 关闭两个写口。
//!
//! 从 twofa_http.rs 按域拆出（行数门禁）。SQL 住 `repo::twofa`，校验函数
//! （`totp_verify` / `totp_verify_login`）留在父模块，这里经 `super::` 引用。

use actix_web::{post, web, HttpRequest, HttpResponse};
use data_encoding::BASE32_NOPAD;
use serde::Deserialize;

use super::{totp_verify, totp_verify_login};
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::repo::twofa;
use crate::state::AppState;

#[derive(Deserialize)]
pub(crate) struct EnableReq {
    pub(crate) code: u32,
}

/// 第二步：输入验证器当前码确认启用
#[post("/me/2fa/enable")]
pub(crate) async fn totp_enable(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<EnableReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    // P-497：启用同样是「用 6 位码决定账号安全状态」的写口。setup 过但没
    // 启用的悬空密钥会一直躺在库里，会话被偷的人可无限试码把它启用——
    // 原主登录便要求一个他可能从没导入验证器的码（与 P-496 同一锁死后果）。
    crate::http::rate_window(&state, &format!("tfaenable:{}", auth.id), 5, 60)
        .await?;
    let secret = twofa::pending_totp_secret(&state.repo.db, auth.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let Some(b32) = secret else {
        return Err(DomainError::Validation(
            "请先生成 2FA 密钥（setup）".into(),
        ));
    };
    let raw = BASE32_NOPAD
        .decode(b32.as_bytes())
        .map_err(|e| DomainError::Validation(format!("密钥损坏: {e}")))?;
    if !totp_verify(&raw, body.code) {
        return Err(DomainError::Validation("验证码不正确".into()));
    }
    twofa::enable_totp(&state.repo.db, auth.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // totp_enabled 在 5s 状态缓存里（V-08）：不失效则开启后仍被判受限 5 秒
    state.user_status_cache.invalidate(auth.id);
    state.repo.audit(Some(auth.id), "2fa.enable", None).await;
    Ok(ok(serde_json::json!({ "enabled": true })))
}

#[derive(Deserialize)]
pub(crate) struct DisableReq {
    pub(crate) code: u32,
}

#[post("/me/2fa/disable")]
pub(crate) async fn totp_disable(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<DisableReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    // P-497：关闭 2FA 是永久移除第二因子。P-408 只堵了重放，失败仍不限次：
    // 现网实测 12 次错码全是 400/1002、没有一次 429。每码在 ±1 窗口内有效，
    // 期望约 33 万次就能试中——会话被偷即可在线爆破关掉 2FA。
    crate::http::rate_window(&state, &format!("tfadisable:{}", auth.id), 5, 60)
        .await?;
    let secret = twofa::enabled_totp_secret(&state.repo.db, auth.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let Some(b32) = secret else {
        return Err(DomainError::Validation("2FA 未启用".into()));
    };
    let raw = BASE32_NOPAD
        .decode(b32.as_bytes())
        .map_err(|e| DomainError::Validation(format!("密钥损坏: {e}")))?;
    // P-408：关掉 2FA 必须走**登录同一把尺**的校验（`totp_verify_login`：
    // 同码防重放，Redis 键 TTL 3 个窗口）。旧写法用裸 `totp_verify` ⇒ 一枚码
    // 在登录时已被消费，90 秒内却仍能被拿来关掉二次验证：两路口各记各的账，
    // 防重放被自己人绕过。对会话劫持者而言「旁观到一次登录」就等于
    // 「可以永久关掉 2FA」，这正是要堵的持久化路径。
    // （`totp_enable` 那处维持裸校验：新密钥的码此前不可能被消费过。）
    if !totp_verify_login(&mut state.redis.clone(), auth.id, &raw, body.code)
        .await
    {
        return Err(DomainError::Validation("验证码不正确".into()));
    }
    twofa::disable_totp(&state.repo.db, auth.id)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // 同上：关掉后高危权限账号立即回到受限会话（V-08 预期行为）
    state.user_status_cache.invalidate(auth.id);
    state.repo.audit(Some(auth.id), "2fa.disable", None).await;
    Ok(ok(serde_json::json!({ "disabled": true })))
}
