//! 作弊探测端点（0069 闭环 + 2026-10-07 保种组审计处置闭环）。
//! 从 misc_handlers.rs 拆出（300 行门禁）。

use crate::authz::perm::CHEAT_CASES_MODERATE;
use crate::authz::require_perm;
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::state::AppState;
use actix_web::{get, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use super::auth_infra::require_auth;

// ============ 作弊探测（0069 闭环查询端：tracker 拒绝 → worker 落库 → 后台可查） ============

#[derive(Deserialize)]
struct CheatEventsQuery {
    limit: Option<i64>,
    /// status=done 列已处置；缺省只列待处置（2026-10-07 保种组审计：处置待办视图）
    #[serde(default)]
    status: Option<String>,
    /// grouped=1：返回全部匹配事件供前端按用户折叠，并带真实 total。
    /// 不能先 LIMIT 再分组——单个高频用户会占满整页、饿死其他用户。
    #[serde(default)]
    grouped: Option<String>,
}

fn grouped_requested(v: Option<&str>) -> bool {
    matches!(v, Some("1" | "true"))
}

/// grouped 是“全部匹配行”模式：忽略 limit，否则分组前被截断仍会饿死后面的
/// 用户。普通模式保留原 50 条默认 / [1,200] clamp。
fn page_limit(grouped: bool, requested: Option<i64>) -> Option<i64> {
    if grouped {
        None
    } else {
        Some(requested.unwrap_or(50).clamp(1, 200))
    }
}

/// cheat_events 列表（staff 专用）：按最近命中倒序。
/// 缺省只返回未处置行（resolved_at IS NULL）——累进处置（cheat_enforce）以
/// 「未处置事件」拉黑做种收益，处置待办是管理组的第一视图；status=done 看历史。
#[get("/admin/cheat-events")]
pub async fn cheat_events_list(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<CheatEventsQuery>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    require_perm(&state, &auth, CHEAT_CASES_MODERATE).await?;
    let grouped = grouped_requested(q.grouped.as_deref());
    let limit = page_limit(grouped, q.limit);
    let resolved = q.status.as_deref() == Some("done");
    let sql = format!(
        "SELECT c.id, c.user_id, c.agent, c.peer_ip, c.reason, \
                c.hits, c.first_seen, c.last_seen, c.resolved_at, \
                u.username \
             FROM cheat_events c \
             LEFT JOIN users u ON u.id = c.user_id \
             WHERE COALESCE(c.resolved_at IS NULL, TRUE) = $1 \
             ORDER BY c.last_seen DESC{}",
        if grouped { "" } else { " LIMIT $2" },
    );
    let rows: Vec<(
        i64,
        i64,
        String,
        Option<String>,
        String,
        i64,
        chrono::DateTime<chrono::Utc>,
        chrono::DateTime<chrono::Utc>,
        Option<chrono::DateTime<chrono::Utc>>,
        Option<String>,
    )> = {
        let mut q = sqlx::query_as(&sql).bind(!resolved);
        if let Some(limit) = limit {
            q = q.bind(limit);
        }
        q.fetch_all(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?
    };
    let total = rows.len();
    let items: Vec<_> = rows
        .into_iter()
        .map(
            |(
                id,
                uid,
                agent,
                ip,
                reason,
                hits,
                first,
                last,
                resolved,
                uname,
            )| {
                serde_json::json!({
                    "id": id, "user_id": uid, "username": uname,
                    "agent": agent, "peer_ip": ip,
                    "reason": reason, "hits": hits,
                    "first_seen": first, "last_seen": last,
                    "resolved_at": resolved,
                })
            },
        )
        .collect();
    let mut body = serde_json::json!({ "items": items });
    if grouped {
        body["total"] = serde_json::json!(total);
        body["grouped"] = serde_json::json!(true);
    }
    Ok(ok(body))
}

#[cfg(test)]
mod tests {
    use super::{grouped_requested, page_limit};

    #[test]
    fn grouped_mode_ignores_limit_and_legacy_page_still_capped() {
        assert!(grouped_requested(Some("1")));
        assert!(grouped_requested(Some("true")));
        assert!(!grouped_requested(None));
        assert_eq!(page_limit(true, Some(50)), None);
        assert_eq!(page_limit(false, Some(50)), Some(50));
        assert_eq!(page_limit(false, Some(999)), Some(200));
    }
}

#[derive(Deserialize)]
struct CheatResolveReq {
    id: i64,
    /// true=标记已处置（恢复该用户做种收益结算）；false=撤销处置重新拉黑
    resolved: bool,
    /// 处置说明（批四十四 P-175：原先这个动作连"为什么"都没地方写）
    #[serde(default)]
    note: Option<String>,
}

/// cheat_events 处置（staff）：置/清 resolved_at。
/// 拉黑口径见 worker seeding_reward——存在未处置 ghost/speed/reset 事件的
/// 用户停发做种收益；这里置位即恢复，撤销即重新拉黑。留审计。
#[post("/admin/cheat-events/resolve")]
pub async fn cheat_events_resolve(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<CheatResolveReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    require_perm(&state, &auth, CHEAT_CASES_MODERATE).await?;
    // 护栏（P-175）：这是「恢复做种收益」的处分动作，原先只要求 staff 身份
    // ⇒ class ≥ 90 的职员可以清掉**自己**名下的作弊事件（自己被 tracker 判定
    // 的 ghost/speed/reset 一笔勾销），也能清上级/站长的。与赦免、改档同族：
    // 操作者必须严格高于被处置的人，自己也在被排除之列（want_uid 缺失报 404）。
    let target: Option<i64> =
        sqlx::query_scalar("SELECT user_id FROM cheat_events WHERE id = $1")
            .bind(body.id)
            .fetch_optional(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let target = target.ok_or(DomainError::NotFound(body.id))?;
    crate::admin_http::guard::ensure_outranks(
        &state.repo.db,
        auth.class_id,
        target,
    )
    .await?;
    // 状态卫语句与赋值分开绑定（$2 在两处语义不同：一个布尔一个时间戳，
    // 共用占位符会 boolean = timestamptz 类型错配——实测 500）
    let n = sqlx::query(
        "UPDATE cheat_events SET resolved_at = $2 \
         WHERE id = $1 AND (resolved_at IS NULL) = $3",
    )
    .bind(body.id)
    .bind(if body.resolved {
        Some(chrono::Utc::now())
    } else {
        None
    })
    .bind(body.resolved)
    .execute(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected();
    if n == 0 {
        return Err(DomainError::Validation("事件不存在或状态未变化".into()));
    }
    let note = body
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    state
        .repo
        .audit_detail(
            Some(auth.id),
            "cheat_event.resolve",
            Some(body.id),
            note,
            Some(serde_json::json!({
                "target_user": target,
                "resolved": body.resolved,
            })),
        )
        .await;
    crate::admin_p3_http::modify_log(
        &state.repo.db,
        target,
        Some(auth.id),
        &format!(
            "作弊事件 #{} 处置：{}",
            body.id,
            note.unwrap_or("（未附说明）")
        ),
    )
    .await;
    Ok(ok(
        serde_json::json!({ "id": body.id, "resolved": body.resolved }),
    ))
}
