//! me 角标聚合（M16 后续）：头像下拉工具行的四个可操作计数。
//! 从 auth_http 按域拆出。

use actix_web::{get, web, HttpRequest, Responder};

use crate::dto::ok;
use crate::errors::DomainResult;
use crate::http::require_auth;
use crate::state::AppState;

/// 工具行角标聚合（user-tools 口径，一次请求取回四个计数）：
/// - unread：主收件箱未读总数（含通知）；notices_unread：其中的通知
/// - tickets：我的工单「已答复待确认」（ticket_status=2）——用户可确认的待办
/// - friend_requests：收到的好友申请（incoming pending）
/// - staff：员工视角队列（无 staff.message 权时为 null 不硬 403）——
///   {reports: 待处理举报, cheaters: 作弊嫌疑会话,
///    staffbox: 未答复用户来信（= 咨询工作台「未答复」total）,
///    alerts: 待处理系统告警（= 「系统告警」页签缺省 total；只画红点，
///    不并入 staffbox 数字）}
///
/// 失败语义：单计数查询失败记 0 不炸整包（角标是锦上添花，不该把整行
/// 工具拖红）；staff 分支无权限时静默置 null，前端不渲染员工入口数字。
#[utoipa::path(
    get,
    path = "/api/v1/me/badges",
    tag = "我的",
    description = "工具行角标聚合：未读私信/工单待确认/好友申请/员工三队列。",
    responses(
        (status = 200, description = "ok"),
        (status = 401, description = "会话未登录（code 2001）")))]
#[get("/me/badges")]
pub async fn me_badges(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let db = &state.repo.db;
    let (unread, notices_unread) = sqlx::query_as::<_, (i64, i64)>(
        "SELECT count(*), \
         count(*) FILTER (WHERE sender_id IS NULL OR kind IS NOT NULL) \
         FROM messages WHERE receiver_id = $1 AND unread = true \
           AND location = 1 AND folder IS NULL \
           AND (sender_id IS DISTINCT FROM receiver_id \
                OR kind IS NOT NULL)",
    )
    .bind(auth.id)
    .fetch_one(db)
    .await
    .unwrap_or_default();
    let tickets = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM staffmessages WHERE user_id = $1 \
         AND ticket_status = 2 AND permission IS NULL",
    )
    .bind(auth.id)
    .fetch_one(db)
    .await
    .unwrap_or(0);
    let friend_requests = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM friendships WHERE friend_id = $1 \
         AND list = 'pending'",
    )
    .bind(auth.id)
    .fetch_one(db)
    .await
    .unwrap_or(0);
    // 员工三队列：无 staff.message 权限整个分支持 null（普通用户照常拿到
    // 前三个计数；不是把 403 演成 0——0 会暗示「队列处理完了」）
    let staff =
        if crate::authz::can(&state, &auth, crate::authz::perm::STAFF_MESSAGE)
            .await
        {
            let reports = sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM reports WHERE status = 0",
            )
            .fetch_one(db)
            .await
            .unwrap_or(0);
            let cheaters = sqlx::query_scalar::<_, i64>(
                // 与 /admin/cheaters 同口径（近 1 小时增量/速度双阈值）
                "SELECT count(*) FROM snatches s \
             JOIN LATERAL (SELECT COALESCE(sum(tl.delta_up), 0)::bigint AS d \
              FROM traffic_ledger tl WHERE tl.user_id = s.user_id \
              AND tl.torrent_id = s.torrent_id \
              AND tl.window_start > now() - interval '1 hour') g ON TRUE \
             WHERE (s.seeding OR s.leeching) \
             AND (g.d > 536870912000 OR g.d / 3600 > 104857600)",
            )
            .fetch_one(db)
            .await
            .unwrap_or(0);
            let staffbox = sqlx::query_scalar::<_, i64>(
                // 2026-12-22 分栏：角标同咨询工作台口径，只数真用户咨询
                // （permission 非空是系统告警，不算待答复工单）。
                "SELECT count(*) FROM staffmessages \
                 WHERE answered = 0 AND permission IS NULL",
            )
            .fetch_one(db)
            .await
            .unwrap_or(0);
            // 0582：待处理系统告警数（alert_state=0，permission 非空）。
            // **不并入 staffbox 数字**（一个数字四种含义已证明对不上）——
            // 前端只拿它画红点。口径 == GET /staffmessages?alerts=1 的缺省 total。
            let alerts = crate::repo::staff_ticket_list::pending_alerts(db)
                .await
                .unwrap_or(0);
            serde_json::json!({
                "reports": reports,
                "cheaters": cheaters,
                "staffbox": staffbox,
                "alerts": alerts,
            })
        } else {
            serde_json::Value::Null
        };
    Ok(ok(serde_json::json!({
        "unread": unread,
        "notices_unread": notices_unread,
        "tickets": tickets,
        "friend_requests": friend_requests,
        "staff": staff,
    })))
}
