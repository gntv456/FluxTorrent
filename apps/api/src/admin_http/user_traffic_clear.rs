//! 清空上传量 / 下载量（2026-12-23 站长反馈：管理操作只有「增量」，把一个
//! 几 TB 的账号归零得自己算负数、还会被 adjust 的单次 ±1 TiB 上限拒掉）。
//!
//! 语义与 `/admin/users/adjust` 同族，护栏一个不少：USER_ADJUST 权限、
//! 严格高于目标等级、走 traffic_ledger 流水、审计 + 变更日志。
//! SQL 住在 `repo/user_traffic.rs`（FRAME §2：H 层禁 sqlx）。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::state::AppState;

use super::guard::{ensure_outranks, staff};

#[derive(Deserialize)]
struct UserTrafficClearReq {
    user_id: i64,
    /// 至少一项为 true
    #[serde(default)]
    clear_uploaded: bool,
    #[serde(default)]
    clear_downloaded: bool,
    /// 留痕理由（可选，≤200 字符，与 adjust 同限）
    #[serde(default)]
    note: Option<String>,
}

#[post("/admin/users/traffic/clear")]
pub(crate) async fn user_traffic_clear(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<UserTrafficClearReq>,
) -> DomainResult<HttpResponse> {
    let auth = staff(&req, &state).await?;
    if !body.clear_uploaded && !body.clear_downloaded {
        return Err(DomainError::Validation(
            "至少选择清空上传量或下载量".into(),
        ));
    }
    if let Some(n) = body.note.as_deref() {
        if n.chars().count() > 200 {
            return Err(DomainError::Validation("note 需 ≤200 字符".into()));
        }
    }
    crate::authz::require_perm(&state, &auth, crate::authz::perm::USER_ADJUST)
        .await?;
    // 清空是伤害性操作：须严格高于目标等级（与 adjust 同判据）
    ensure_outranks(&state.repo.db, auth.class_id, body.user_id).await?;

    // reason 前缀 admin-clear: 与 admin-adjust: 区分，对账时一眼能认出是「清空」
    let reason = body
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("admin-clear:{}/{}", auth.id, s))
        .unwrap_or_else(|| format!("admin-clear:{}", auth.id));
    let done = state
        .repo
        .clear_user_traffic(
            body.user_id,
            body.clear_uploaded,
            body.clear_downloaded,
            auth.id,
            &reason,
        )
        .await?;

    state
        .repo
        .audit_detail(
            Some(auth.id),
            "user.traffic.clear",
            Some(body.user_id),
            body.note.as_deref().map(str::trim),
            Some(serde_json::json!({
                "cleared_up": done.cleared_uploaded,
                "cleared_down": done.cleared_downloaded,
            })),
        )
        .await;
    crate::admin_p3_http::modify_log(
        &state.repo.db,
        body.user_id,
        Some(auth.id),
        &format!(
            "清空流量 up-{}/down-{}",
            done.cleared_uploaded, done.cleared_downloaded
        ),
    )
    .await;
    Ok(ok(serde_json::json!({
        "user_id": body.user_id,
        "uploaded": done.uploaded, "downloaded": done.downloaded,
        "cleared_uploaded": done.cleared_uploaded,
        "cleared_downloaded": done.cleared_downloaded,
    })))
}
