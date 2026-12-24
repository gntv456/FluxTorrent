//! 生态兼容层 ③a：PT-Plugin-Plus 聚合端点（朱雀口径）。

use actix_web::{get, web, HttpRequest, HttpResponse};

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::openapi_http::{no_store, require_token, with_rl};
use crate::state::AppState;

/// `/api/plugins/ptppUserInfo`：按 PT-Plugin-Plus 的字段命名一次性返回用户面板数据。
/// 这是朱雀（zhuque.in）验证过的「自研站进插件生态的最短路径」——插件的用户信息卡片、
/// 等级/魔力展示、未读提醒全部取自本端点，字段名即插件 schema 的约定。
/// 鉴权走开放 API Token（比朱雀的 cookie+CSRF 更适合纯前端插件外的工具）。
#[utoipa::path(
    get,
    path = "/api/v1/plugins/ptppUserInfo",
    tag = "兼容层(NP)",
    description = "PT-Plugin-Plus 字段口径聚合端点：插件用户卡的全部字段。\
不返回 passkey；下载请先签临时下载凭证。",
    responses(
        (status = 200, description = "PtppUser"),
        (status = 401, description = "Token 无效/已撤销/未传（code 2001）"),
        (status = 429, description = "限流（code 1015），带 Retry-After: 60"),
    )
)]
#[get("/plugins/ptppUserInfo")]
async fn ptpp_user_info(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<HttpResponse> {
    let tk = require_token(&req, &state).await?;
    let uid = tk.uid;
    let row: Option<(
        i64,
        String,
        i64,
        i64,
        i64,
        i64,
        i32,
        chrono::DateTime<chrono::Utc>,
    )> = sqlx::query_as(
        "SELECT u.id, u.username, u.spark_balance, u.uploaded, u.downloaded, \
                u.seeding_size, \
                u.class_id, u.created_at \
         FROM users u WHERE u.id = $1 AND u.status < 2",
    )
    .bind(uid)
    .fetch_optional(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((
        id,
        name,
        bonus,
        uploaded,
        downloaded,
        seeding_size,
        class_id,
        join_time,
    )) = row
    else {
        return Err(DomainError::Unauthorized);
    };
    let class_name: String =
        sqlx::query_scalar("SELECT name FROM user_classes WHERE id = $1")
            .bind(class_id)
            .fetch_optional(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?
            .unwrap_or_else(|| "LV0".into());
    // P-545：未读只算「点进收件箱看得见的」——已删/移入文件夹的不计。
    // 旧写法吃 read_at IS NULL，插件据此把已删的信报成永久未读，而站内
    // 没有任何入口能清掉它（与 /me、message_stream::unread_inbox 同尺）。
    let (seeding, leeching, invites, unread_messages, seed_points): (
        i64,
        i64,
        i64,
        i64,
        i64,
    ) = sqlx::query_as(
        "SELECT \
        (SELECT count(*) FROM snatches WHERE user_id = $1 AND seeding), \
        (SELECT count(*) FROM snatches WHERE user_id = $1 AND leeching), \
        (SELECT count(*) FROM invites WHERE inviter_id = $1 AND status = 0 \
            AND expires_at > now()), \
        (SELECT count(*) FROM messages WHERE receiver_id = $1 \
            AND unread AND location = 1 AND folder IS NULL \
            AND (sender_id IS DISTINCT FROM receiver_id \
                 OR kind IS NOT NULL)), \
        (SELECT COALESCE(sum(seeded_seconds), 0) / 3600 FROM snatches \
         WHERE user_id = $1)",
    )
    .bind(uid)
    .fetch_one(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 时魔：插件用户卡的「时魔」列此前恒为 0 —— 端点只给余额（bonus），
    // 没有每小时口径。取经济域的同一份预估（与 worker 结算、页面 /me/spark
    // 同源），跨域调用而非在此另算，免得两处口径漂移。
    let bonus_per_hour =
        crate::economy_http::bonus_per_hour(&state.repo, uid).await;
    // 发布数（本人名下种子数）：SQL 住在 R 层。
    let uploads = crate::repo::user_stats::upload_count(&state.repo, uid).await;
    Ok(no_store(with_rl(
        ok(serde_json::json!({
            // 插件契约字段（PT-Plugin-Plus TNode schema 口径）
            "id": id,
            "name": name,
            "bonus": bonus,
            // 做种积分（1 积分 = 1 小时做种，P1-6 口径）：PT-depiler /
            // PT-Plugin-Plus 用户卡 IPtppUserInfo.seedingPoints 的同名
            // 字段（2026-11-18 #反馈：插件「积分」列只显示余额一行，
            // 做种积分一行恒空）。与档案页 seed_seconds 同源
            // （sum(snatches.seeded_seconds)/3600）。
            "seedingPoints": seed_points,
            // 时魔（每小时火花）：与页面「我的魔力」同口径
            "bonusPerHour": bonus_per_hour,
            "uploaded": uploaded,
            "downloaded": downloaded,
            "seeding": seeding,
            "leeching": leeching,
            "seedingSize": seeding_size,
            // 发布数（本人名下种子数）
            "uploads": uploads,
            "invites": invites,
            "levelName": class_name,
            "joinTime": join_time,
            "messageCount": unread_messages,
            "isLogged": true,
        })),
        &tk,
    )))
}
