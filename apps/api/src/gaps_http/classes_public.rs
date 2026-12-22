//! P2 触点补齐（0226）：等级要求公开页 + 自助解封（首次宽恕）。
//!
//! · `/classes`：UNIT3D `/groups/requirements` 口径——等级门槛与特权对全站
//!   用户公开透明（触点 #2「了解门槛」）。数据单源 class_rules/user_classes，
//!   只读；登录即可看（不泄敏感，规则页本就该公开）。
//! · `POST /auth/self-unban`：被封用户凭封禁邮件里的一次性令牌匿名解封
//!   （触点 #24；0576 起改令牌认人——登录态对被封账号不可达，旧写法的
//!   解封分支从未生效）。前提 self_unban_cooldown_hours > 0（站长启用）；
//!   用掉一次记 users.self_unban_used，audit 留痕。

use actix_web::{get, post, web, HttpRequest, HttpResponse, Responder};
use serde_json::json;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// 等级要求公开页（登录态；只读聚合）
#[get("/classes")]
pub(super) async fn classes_public(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    // 成长线（0-12）+ 门槛四维；职务级（90+）不列门槛、只列名称
    // has_rule：这一档在 class_rules 里有没有规则行。贵宾（20）这类
    // 「捐赠/任命发放」档只存在于 user_classes，四维是 COALESCE 出来的
    // 占位 0，前端若把它们一并画进晋升阶梯，成员读到的是
    // 「贵宾不设门槛，人人都该是贵宾」（批十七 P-24）。
    let rows: Vec<(
        i32,
        String,
        i64,
        i64,
        i64,
        i64,
        bool,
        bool,
        Option<i64>,
        Option<i64>,
        Option<i32>,
        Option<i32>,
    )> = sqlx::query_as(
        "SELECT uc.id, uc.name, \
                    COALESCE(cr.min_uploaded, 0)::bigint, \
                    COALESCE(cr.min_download_count, 0)::bigint, \
                    COALESCE(cr.min_seed_hours, 0)::bigint, \
                    COALESCE(cr.min_account_age_days, 0)::bigint, \
                    COALESCE(cr.demotable, false), \
                    (cr.class_id IS NOT NULL) AS has_rule, \
                    cr.min_downloaded, cr.min_seed_volume, \
                    cr.min_seed_count, cr.min_ratio_bp \
             FROM user_classes uc \
             LEFT JOIN class_rules cr ON cr.class_id = uc.id \
             WHERE uc.id < 90 \
             ORDER BY uc.id",
    )
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let staff: Vec<(i32, String)> = sqlx::query_as(
        "SELECT id, name FROM user_classes WHERE id >= 90 ORDER BY id",
    )
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let me_class: i32 =
        sqlx::query_scalar("SELECT class_id FROM users WHERE id = $1")
            .bind(auth.id)
            .fetch_one(&state.repo.db)
            .await
            .unwrap_or(0);
    // E3：本人四维现状（与 worker class_auto_adjust 的 stats 同一口径），
    // 前端算「距下一级还差多少」。账龄按日截断，与 EXTRACT(DAY) 升级判定一致。
    let me_stats =
        sqlx::query_as::<_, (i64, i64, i64, i64, i64, i64, i64, i64)>(
            "SELECT u.uploaded::bigint, \
                (SELECT count(*) FROM snatches s WHERE s.user_id = u.id \
                  AND s.completed_at IS NOT NULL)::bigint, \
                (SELECT COALESCE(sum(s.seeded_seconds),0)/3600 FROM snatches s \
                  WHERE s.user_id = u.id)::bigint, \
                EXTRACT(DAY FROM now() - u.created_at)::bigint, \
                u.downloaded::bigint, \
                (SELECT COALESCE(sum(t.size),0) FROM snatches s \
                   JOIN torrents t ON t.id = s.torrent_id \
                  WHERE s.user_id = u.id AND s.seeding)::bigint, \
                (SELECT count(*) FROM snatches s WHERE s.user_id = u.id \
                  AND s.seeding)::bigint, \
                CASE WHEN u.downloaded = 0 THEN 2147483647 \
                     ELSE (u.uploaded * 10000 \
                           / NULLIF(u.downloaded, 0)) \
                END::bigint \
         FROM users u WHERE u.id = $1",
        )
        .bind(auth.id)
        .fetch_optional(&state.repo.db)
        .await
        .ok()
        .flatten()
        .map(|(up, dl, sh, age, dlv, sv, sc, rbp)| {
            json!({
                "uploaded": up, "download_count": dl,
                "seed_hours": sh, "account_age_days": age,
                "downloaded": dlv, "seed_volume": sv,
                "seed_count": sc, "ratio_bp": rbp,
            })
        });
    Ok(ok(json!({
        "me_class": me_class,
        "me_stats": me_stats,
        "classes": rows.iter().map(
            |(id, name, up, dl, sh, age, demo, has_rule, mdl, msv, msc, mrb)| {
                json!({
                    "id": id, "name": name, "has_rule": has_rule,
                    "min_uploaded": up, "min_download_count": dl,
                    "min_seed_hours": sh, "min_account_age_days": age,
                    "demotable": demo,
                    "min_downloaded": mdl, "min_seed_volume": msv,
                    "min_seed_count": msc, "min_ratio_bp": mrb,
                })
            },
        ).collect::<Vec<_>>(),
        "staff_classes": staff.iter().map(|(id, name)| json!({
            "id": id, "name": name,
        })).collect::<Vec<_>>(),
    })))
}

/// 自助解封（首次宽恕）：凭封禁邮件里的一次性令牌匿名调用（0576）。
///
/// 认人靠令牌（邮箱控制权），不靠登录态——被封账号本来就拿不到 token
/// （登录口过滤 status<2、require_auth 对 status>=2 一律拒），旧写法把
/// 「status==2 → 解封」放在 require_auth 之后，那个分支从未可达。
#[derive(serde::Deserialize)]
pub(super) struct SelfUnbanReq {
    token: String,
}

#[post("/auth/self-unban")]
pub(super) async fn self_unban(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<SelfUnbanReq>,
) -> DomainResult<HttpResponse> {
    use crate::repo::self_unban as repo;
    // 匿名口必须限流（P-105 同族）：令牌是 24B 随机猜不中，但撞库与
    // 打库的门槛都在这条口上；与 /auth/password/reset 同档 10 次/分钟/IP。
    crate::http::rate_window(
        &state,
        &format!("selfunban:{}", crate::http::client_ip(&req)),
        10,
        60,
    )
    .await?;
    if !repo::feature_on(&state.repo).await {
        return Err(DomainError::Validation(
            "本站未开放自助解封，请联系管理组申诉".into(),
        ));
    }
    // 令牌无效 / 过期 / 已焚 / 持有人未被封 / 机会已用——一律同一句：
    // 错码可分辨就是一台令牌试错预言机（reset.rs P-105 同一口径）。
    let Some((uid, _status, _used)) =
        repo::lookup_by_token(&state.repo, &body.token)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?
    else {
        return Err(DomainError::Validation(
            "链接无效或已过期，请走申诉通道".into(),
        ));
    };
    // 解封：status 2→0（0001 口径 0=正常 1=禁言 2=封号）+ 标记机会已用 +
    // 焚令牌，单事务；0 行 = 并发重放或状态已变。
    let n = repo::redeem(&state.repo, uid)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    if n == 0 {
        return Err(DomainError::Validation(
            "链接无效或已过期，请走申诉通道".into(),
        ));
    }
    state.user_status_cache.invalidate(uid);
    state.repo.audit(Some(uid), "self_unban", Some(uid)).await;
    Ok(ok(json!({ "unbanned": true })))
}
