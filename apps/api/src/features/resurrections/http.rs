//! 死种复活（0073 Graveyard）：列表/认领/我的。
//! 从 ops_http/preserve.rs 按域拆出。

use actix_web::{get, post, web, HttpRequest, HttpResponse, Responder};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

mod res_list_sql;
use self::res_list_sql::{count_sql, list_sql, sort_of};

/// 死种口径（列表、单人领取共用）：没有做种者，且近 30 天无人从本站
/// snatch 过该种。领取口必须与列表同一把尺——否则界面上看不到的活种
/// 也能直接打接口认领（P-483 实测：seeders=2 的种 claim 回 200），还会
/// 占掉 `resurrections_torrent_id_key` 的唯一槽位，让真正的抢救排不进来。
/// 组队入口**不**用这把尺：它服务的是濒危页（seeders 1..阈值），队长下载
/// 后再发起协作，必然有近期 snatch 活动（见 social_http/team.rs）。
pub(crate) const DEAD_TORRENT_CLAUSE: &str =
    "t.seeders = 0 AND NOT EXISTS (SELECT 1 FROM snatches s \
     WHERE s.torrent_id = t.id \
       AND s.last_seen_at > now() - interval '30 days')";

/// 拯救区列表（登录可见）。
/// 审计修复（P2）：旧版恒取最老 50 条——新死种排不进列表，已改「最近
/// 有活动」倒序。0284 P1-5：契约前置可见（行内带 required_hours/
/// reward_sparks）。2026-11-29 站长口径：行字段拉齐 TorrentListItem、
/// promotion 走 promo::col_kind()（旧版填了 ends_at 时间戳，
/// 前端 promotionBadge 认不出来 ⇒ 促销角签从不显示）；排序/分页与
/// /preserve、/torrents 同款白名单（用户串只查表，永不内插）。
#[get("/resurrections")]
pub(crate) async fn resurrection_list(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<ResListQuery>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let ekind = crate::torrents::promo::col_kind(); // 0548 物化列
    let eends = crate::torrents::promo::col_ends();
    let page = q.page.unwrap_or(1).max(1);
    // 每页条数白名单（资源库同款 20/50/100；异常值回落 50）
    let per = match q.limit.unwrap_or(50).clamp(1, 100) {
        20 => 20i64,
        100 => 100i64,
        _ => 50i64,
    };
    let offset = crate::dto::page_offset(page, per);
    let sort = sort_of(q.sort.as_deref());
    let keyword = q
        .keyword
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(crate::http::like_pattern);
    let rows: Vec<ResRow> = sqlx::query_as(&list_sql(&ekind, &eends, &sort))
        .bind(keyword.as_deref())
        .bind(per)
        .bind(offset)
        .bind(auth.id)
        .fetch_all(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let total: i64 = sqlx::query_scalar(&count_sql())
        .bind(keyword.as_deref())
        .fetch_one(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(serde_json::json!({
        "items": rows, "total": total, "page": page, "per_page": per,
    })))
}

/// 列表行（0284 P1-5 起为对象形态；旧元组 [id,name,size] 消费方为前端
/// resurrection-panel.tsx，同步升级）。2026-11-29 与 TorrentListItem 拉齐：
/// 前端按资源库同款 TorrentListViews 渲染（id/info_hash/approval_status/
/// rating/imdb_id 补齐；PromotionKind 走 promo::col_kind）。
#[derive(sqlx::FromRow, serde::Serialize)]
pub(crate) struct ResRow {
    torrent_id: i64,
    id: i64,
    info_hash: String,
    name: String,
    small_descr: Option<String>,
    size: i64,
    seeders: i32,
    leechers: i32,
    times_completed: i32,
    comments: i64,
    category_id: i32,
    medium_id: Option<i32>,
    grade_id: Option<i32>,
    edition_id: Option<i32>,
    #[serde(rename = "official")]
    official_tag: bool,
    anonymous: bool,
    sticky: bool,
    approval_status: i16,
    tags: Option<serde_json::Value>,
    rating: Option<String>,
    poster: Option<String>,
    imdb_id: Option<String>,
    owner_name: Option<String>,
    created_at: chrono::DateTime<chrono::Utc>,
    promotion: Option<String>,
    promotion_ends_at: Option<chrono::DateTime<chrono::Utc>>,
    required_hours: i32,
    reward_sparks: i64,
    can_claim: bool,
}

/// 拯救区列表查询参数（sort/分页/条数，与 /preserve、/torrents 同口径）
#[derive(Deserialize)]
pub(crate) struct ResListQuery {
    #[serde(default)]
    sort: Option<String>,
    #[serde(default)]
    page: Option<i64>,
    /// 每页条数（资源库同款白名单 20/50/100）
    #[serde(default)]
    limit: Option<i64>,
    #[serde(default)]
    keyword: Option<String>,
}

#[derive(Deserialize)]
struct ResClaimReq {
    torrent_id: i64,
}

/// 领取复活任务（一种一任务，CAS 防并发双领）；required_hours 领取时快照（可配）。
#[post("/resurrections/claim")]
pub(crate) async fn resurrection_claim(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<ResClaimReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    // 领取门槛：不能救自己的种（U3D 口径——自己的死种自己救没有增量价值）；
    // 且必须真是死种（与列表同谓词），顺带快照领取者的做种基线。
    let (owner, dead, seed_base) =
        sqlx::query_as::<_, (Option<i64>, bool, i64)>(&format!(
            "SELECT t.owner_id, ({dead}) AS dead, \
                COALESCE((SELECT s.seeded_seconds FROM snatches s \
                          WHERE s.user_id = $2 AND s.torrent_id = t.id), \
                         0)::bigint AS seed_base \
         FROM torrents t WHERE t.id = $1 AND t.approval_status = 1",
            dead = DEAD_TORRENT_CLAUSE
        ))
        .bind(body.torrent_id)
        .bind(auth.id)
        .fetch_optional(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?
        .ok_or(DomainError::NotFound(body.torrent_id))?;
    if owner == Some(auth.id) {
        return Err(DomainError::Validation("不能领取自己发布的种子".into()));
    }
    if !dead {
        return Err(DomainError::Validation(
            "该种子当前仍有会员在做种或近 30 天有下载活动，无需复活".into(),
        ));
    }
    let inserted: Option<(i32, i64)> = sqlx::query_as(
        "INSERT INTO resurrections (torrent_id, user_id, required_hours, \
         reward_sparks, seed_base_seconds) \
         VALUES ($1, $2,
           COALESCE((SELECT value::int FROM site_settings WHERE \
            name = 'resurrection_hours'), 240),
           COALESCE((SELECT value::bigint FROM site_settings WHERE \
            name = 'resurrection_reward'), 5000), $3)
         ON CONFLICT (torrent_id) DO NOTHING \
         RETURNING required_hours, reward_sparks",
    )
    .bind(body.torrent_id)
    .bind(auth.id)
    .bind(seed_base)
    .fetch_optional(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((hours, sparks)) = inserted else {
        // P-457：`resurrections_torrent_id_key` 是全表 UNIQUE(torrent_id)，
        // 一个种只能有一条任务行——`done` / `expired` 这些**终态行**照样
        // 占位。旧文案统一回「已有进行中的复活任务」对终态行是谎话：根本
        // 没有任务在跑，用户等多久都领不到。列表侧已改成「有任何行就不露出」，
        // 这里给直接打接口的人把真话说完。
        let occ: Option<(String, bool)> = sqlx::query_as(
            "SELECT r.status::text, r.user_id = $2 FROM resurrections r \
             WHERE r.torrent_id = $1",
        )
        .bind(body.torrent_id)
        .bind(auth.id)
        .fetch_optional(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        let msg = match occ {
            Some((st, true)) if st == "open" => {
                "这个种子的复活任务是你自己领的，进度在「我的复活任务」里看"
                    .to_string()
            }
            Some((st, false)) if st == "open" => {
                "该种子已有会员在复活，同一资源不重复开任务".to_string()
            }
            Some((st, _)) if st == "done" => {
                "该种子此前已被成功复活，同一资源只开一次复活任务".to_string()
            }
            Some((st, _)) => {
                format!(
                    "该种子的复活任务已结束（状态 {st}），\
                         同一资源只开一次复活任务"
                )
            }
            // 冲突却读不到行＝并发窗口（他人刚领完又被删号清行）
            None => "该种子已有进行中的复活任务".to_string(),
        };
        return Err(DomainError::Validation(msg));
    };
    state
        .repo
        .audit(Some(auth.id), "resurrection.claim", Some(body.torrent_id))
        .await;
    Ok(ok(serde_json::json!({
        "torrent_id": body.torrent_id,
        "required_hours": hours,
        "reward_sparks": sparks,
        "reward": format!("{sparks} 魔力 + 1 枚免费券 + 该种 7 天免费"),
        "note": "worker 每小时自动验收：领取后新增做种时长达标且当前仍在做种即发奖"
    })))
}

/// 我的复活任务
#[get("/resurrections/mine")]
pub(crate) async fn resurrection_my(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    // P-483 起验收按「领取后新增」判定，进度必须同口径：旧版回累计
    // seeded_seconds，老会员看到「已做种 500h / 要求 240h」却永远不达标。
    let rows: Vec<(i64, i64, i32, chrono::DateTime<chrono::Utc>, String, i64)> =
        sqlx::query_as(
            "SELECT r.torrent_id, r.reward_sparks, r.required_hours, \
                r.claimed_at, r.status, \
                GREATEST(COALESCE(s.seeded_seconds, 0)::bigint \
                         - r.seed_base_seconds, 0) \
         FROM resurrections r \
         LEFT JOIN snatches s ON s.user_id = r.user_id \
                AND s.torrent_id = r.torrent_id \
         WHERE r.user_id = $1 ORDER BY r.claimed_at DESC LIMIT 50",
        )
        .bind(auth.id)
        .fetch_all(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(rows))
}
