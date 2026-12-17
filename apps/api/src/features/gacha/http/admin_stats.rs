//! 后台巡检只读统计：GET /admin/gacha/stats（user.adjust）。
//! 发放端点在 staff.rs；这里只聚合，不重复编辑器（内容进包，方案 §3）。

use actix_web::{get, web, HttpRequest, HttpResponse};

use crate::authz;
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

type Db = web::Data<std::sync::Arc<AppState>>;

#[get("/admin/gacha/stats")]
pub(crate) async fn gacha_admin_stats(
    state: Db,
    req: HttpRequest,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    authz::require_perm(&state, &auth, authz::perm::USER_ADJUST).await?;
    // 余额合计走「快照优先、无快照回落流水净额」的合并口径（审计 P2-1）：
    // 旧写法只 SUM 快照表，只在流水里有券/碎片的会员被整笔漏算（与
    // shards::shard_balance 的读侧口径同源）。先并出用户全集再左连两张表。
    let (banners, cards, draws, lit_users, tickets, shards): (
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
    ) = sqlx::query_as(
        "SELECT \
         (SELECT count(*) FROM gacha_banners WHERE enabled), \
         (SELECT count(*) FROM gacha_cards WHERE enabled), \
         (SELECT count(*) FROM gacha_draws), \
         (SELECT count(DISTINCT user_id) FROM gacha_user_cards), \
         (SELECT COALESCE(sum(COALESCE(b.balance, l.net, 0)), 0)::bigint \
            FROM (SELECT user_id FROM gacha_ticket_balance \
                  UNION SELECT user_id FROM gacha_ticket_ledger) u \
            LEFT JOIN gacha_ticket_balance b ON b.user_id = u.user_id \
            LEFT JOIN (SELECT user_id, sum(delta) AS net \
                       FROM gacha_ticket_ledger GROUP BY user_id) l \
                   ON l.user_id = u.user_id), \
         (SELECT COALESCE(sum(COALESCE(b.balance, l.net, 0)), 0)::bigint \
            FROM (SELECT user_id FROM gacha_shard_balance \
                  UNION SELECT user_id FROM gacha_shard_ledger) u \
            LEFT JOIN gacha_shard_balance b ON b.user_id = u.user_id \
            LEFT JOIN (SELECT user_id, sum(delta) AS net \
                       FROM gacha_shard_ledger GROUP BY user_id) l \
                   ON l.user_id = u.user_id)",
    )
    .fetch_one(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(serde_json::json!({
        "banners": banners,
        "cards": cards,
        "draws": draws,
        "litUsers": lit_users,
        "tickets": tickets,
        "shards": shards,
    })))
}
