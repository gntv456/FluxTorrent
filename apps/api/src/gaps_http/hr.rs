//! H&R 赦免三端点（0020）：单发 / 批量 / 自救。
//! 从 gaps_http.rs 按域拆出。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

// 读侧（GET /me/hr）在 hr_mine.rs，SQL 在 repo/hr.rs。

#[derive(Deserialize)]
struct PardonReq {
    user_id: i64,
    torrent_id: i64,
    note: String,
}

/// H&R 赦免（staff）：违规 → pardoned，violation 标记 resolved
#[post("/admin/hr/pardon")]
pub async fn hr_pardon(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<PardonReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(&state, &auth, crate::authz::perm::HR_PARDON)
        .await?;
    if body.note.trim().is_empty() {
        return Err(DomainError::Validation("赦免必须填理由".into()));
    }
    // 判据（护栏 / 只赦 violated / 理由进审计与留痕）收在
    // `services::hr_pardon::pardon_one`（FRAME F2 示范抽离）——这一段与
    // 另两口原先各写一份 SQL，三天里漂了三处，批四十三 P-165~P-167 立案后合并。
    let done = crate::services::hr_pardon::pardon_one(
        &state,
        auth.id,
        auth.class_id,
        "hr.pardon",
        body.user_id,
        body.torrent_id,
        &body.note,
    )
    .await?;
    if !done {
        return Err(DomainError::Validation("无待赦免的 H&R 违规".into()));
    }
    Ok(ok(serde_json::json!({ "pardoned": true })))
}

#[derive(Deserialize)]
struct BatchPardonReq {
    /// 批量豁免目标：(user_id, torrent_id) 对列表；空数组报错
    items: Vec<BatchPardonItem>,
    note: String,
}

#[derive(Deserialize)]
struct BatchPardonItem {
    user_id: i64,
    torrent_id: i64,
}

/// H&R 批量赦免（staff）：一次豁免多条违规（NP postmanage 批量口径）。
/// 单条失败不回滚其他（每对独立 UPDATE），返回成功/跳过明细。
#[post("/admin/hr/pardon/batch")]
pub async fn hr_pardon_batch(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<BatchPardonReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(&state, &auth, crate::authz::perm::HR_PARDON)
        .await?;
    if body.note.trim().is_empty() {
        return Err(DomainError::Validation("赦免必须填理由".into()));
    }
    if body.items.is_empty() || body.items.len() > 500 {
        return Err(DomainError::Validation(
            "批量豁免条目须在 1~500 之间".into(),
        ));
    }
    // 整批先过一遍护栏（任一目标赦不得就一个都不动），再逐条走共用判据
    // `services::hr_pardon`：只赦 violated、理由进审计与留痕、回清 hr_flag。
    let ids: Vec<i64> = body.items.iter().map(|it| it.user_id).collect();
    crate::services::hr_pardon::ensure_all_pardonable(
        &state,
        auth.class_id,
        &ids,
    )
    .await?;
    let mut pardoned: Vec<serde_json::Value> = Vec::new();
    let mut skipped: Vec<serde_json::Value> = Vec::new();
    for it in &body.items {
        let done = crate::services::hr_pardon::pardon_one(
            &state,
            auth.id,
            auth.class_id,
            "hr.pardon_batch",
            it.user_id,
            it.torrent_id,
            &body.note,
        )
        .await?;
        let pair = serde_json::json!({
            "user_id": it.user_id,
            "torrent_id": it.torrent_id,
        });
        if done {
            pardoned.push(pair);
        } else {
            skipped.push(pair);
        }
    }
    state
        .repo
        .audit(Some(auth.id), "hr.pardon_batch", None)
        .await;
    Ok(ok(serde_json::json!({
        "pardoned": pardoned, "skipped": skipped,
        "pardoned_count": pardoned.len(), "skipped_count": skipped.len(),
    })))
}

#[derive(Deserialize)]
struct SelfPardonReq {
    torrent_id: i64,
    /// 兼容旧客户端；新客户端传确认时展示的价格。
    #[serde(default)]
    expected_price: Option<i64>,
}

pub(super) async fn self_pardon_price(state: &AppState) -> DomainResult<i64> {
    let price: i64 = sqlx::query_scalar(
        "SELECT COALESCE(NULLIF((SELECT value FROM site_settings \
         WHERE name = 'cancel_hr'), '')::bigint, 20000)",
    )
    .fetch_one(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(price.clamp(0, 10_000_000))
}

/// 自助免罪（B-02）：按站点 cancel_hr 收费，赦免自己一条 violated H&R。
#[post("/me/hr/pardon")]
pub async fn hr_self_pardon(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<SelfPardonReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let self_pardon_price = self_pardon_price(&state).await?;
    if body.expected_price.is_some_and(|v| v != self_pardon_price) {
        return Err(DomainError::Validation(
            "免罪价格已变化，请重新确认".into(),
        ));
    }
    // 扣费、赦免与回清标记同事务。违规不存在、已处理或任一步失败均回滚。
    let mut tx = state
        .repo
        .db
        .begin()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let idem = format!("hr-self-pardon:{}:{}", auth.id, body.torrent_id);
    let outcome = crate::economy_http::spend_spark_tx(
        &mut tx,
        auth.id,
        self_pardon_price,
        "hr_pardon",
        &idem,
        "hr",
        body.torrent_id,
    )
    .await?;
    // Replayed 命中历史扣费，不再执行赦免与分成。
    if !matches!(outcome, crate::economy_http::SpendOutcome::Spent) {
        return Err(DomainError::Validation(
            "该违规已处理过，请勿重复提交".into(),
        ));
    }
    let n = sqlx::query(
        "UPDATE hr_snapshots SET status = 'pardoned', pardoned_by = $1, \
         updated_at = now() \
         WHERE user_id = $1 AND torrent_id = $2 AND status = 'violated' \
         RETURNING user_id",
    )
    .bind(auth.id)
    .bind(body.torrent_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if n.is_none() {
        return Err(DomainError::Validation("无待免罪的 H&R 违规".into()));
    }
    sqlx::query(
        "UPDATE hr_violations SET resolved_at = now(), resolved_by = $1 \
         WHERE user_id = $1 AND torrent_id = $2 AND resolved_at IS NULL",
    )
    .bind(auth.id)
    .bind(body.torrent_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 与 staff 赦免同一副作用（services::hr_pardon）：worker 只把
    // snatches.hr_flag 置 TRUE，全库没有回清路径 ⇒ 不在这里清的话，
    // 用户付火花免罪后，管理员用户详情页仍挂着 H&R 标记。
    sqlx::query(
        "UPDATE snatches SET hr_flag = FALSE WHERE user_id = $1 \
         AND torrent_id = $2",
    )
    .bind(auth.id)
    .bind(body.torrent_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    state
        .repo
        .audit(Some(auth.id), "hr.self_pardon", Some(body.torrent_id))
        .await;
    // 0424 免罪费分成发布者（同类站对标 A1）：钱从已扣的免罪费里分，
    // 自发种/发布者异常/比例关时不分成。分成入账失败不影响免罪结果
    // （earn 幂等，极端故障时钱留在系统侧，不产生净增发）。
    let share = crate::services::hr_pardon::share_to_publisher(
        &state.repo.db,
        auth.id,
        body.torrent_id,
        self_pardon_price,
        &idem,
    )
    .await
    .inspect_err(|e| {
        // P-470：免罪费已扣、分成却没发成功时不许无声——发布者少拿一笔，
        // 钱留在系统侧，而免罪已经生效、无法重放（幂等键不会再被调用）。
        tracing::warn!(user = auth.id, torrent = body.torrent_id, %e,
            "H&R 免罪费分成入账失败，须人工补");
    })
    .unwrap_or(0);
    Ok(ok(serde_json::json!({
        "pardoned": body.torrent_id,
        "cost": self_pardon_price,
        "publisher_share": share,
    })))
}
