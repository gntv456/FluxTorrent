//! 首页五大板块 + 布局。
//! 从 http.rs 按域拆出。

use super::auth_infra::require_auth;
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::state::AppState;
use actix_web::{get, web, HttpRequest, Responder};
use redis::AsyncCommands;

/// 首页共享段 Redis 缓存键（0152）：公告/资源统计/站点数据/娱乐流水/友链/排版。
/// 写失效式（Gazelle 范式）：管理端 news/links/home_layout/promos 写操作 DEL 本键，
/// TTL 300s 兜底覆盖种子发布（资源统计）与游戏流水这类无写入口的慢变化。
// v4：统计口径修正、真实转盘派彩，签到里程碑移出共享缓存。
pub const HOME_SHARED_CACHE_KEY: &str = "cache:home:shared:v4";

/// 供管理端写路径主动失效（写失效式缓存，Gazelle 范式）
pub async fn invalidate_home_cache(state: &AppState) {
    let mut c = state.redis.clone();
    let _: Result<(), _> = c.del(HOME_SHARED_CACHE_KEY).await;
}

/// 首页汇总：共享段（缓存 300s + 写失效）+ 个人段（签到日历，逐用户实时）。
/// 首页对比调研 0152：此前每次访问打 10+ 条实时 SQL，是全参评项目中唯一零缓存的首页；
/// 拆分口径对齐 UNIT3D「凡带 per-user 态的查询绕开共享缓存」——签到日历/补签卡
/// 留在个人段，其余六段进共享缓存。Redis 故障 fail-open 直查库。
#[get("/home")]
pub async fn home_sections(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<super::home_settings::HomeQuery>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let uid = auth.id;

    // ---- 共享段：读缓存（fail-open）----
    let mut c = state.redis.clone();
    let hit: Option<String> = AsyncCommands::get(&mut c, HOME_SHARED_CACHE_KEY)
        .await
        .unwrap_or(None);
    // 即使 Redis 的 5 分钟 TTL 未到，站点日一变也不能把昨天的数标成今天。
    let today = (chrono::Utc::now() + chrono::Duration::hours(8)).date_naive();
    let shared: serde_json::Value = match hit
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .filter(|v| {
            v["resource_stats"]["series"][29]["date"] == today.to_string()
        }) {
        Some(v) => v,
        None => {
            let v = home_shared_fresh(&state, today).await?;
            if let Ok(s) = serde_json::to_string(&v) {
                let _: Result<(), _> = AsyncCommands::set_ex(
                    &mut c,
                    HOME_SHARED_CACHE_KEY,
                    s,
                    300u64,
                )
                .await;
            }
            v
        }
    };

    // ---- 个人段：签到日历（per-user，永不进共享缓存）----
    // 二审 G8：attendance/games 模块关闭时不下发对应板块（前端也无入口），
    // 空数据会让关闭模块的站首页仍出现签到日历/抽奖流水。
    let attendance_on = state.require_module("attendance").await.is_ok();
    let mut out = shared;
    if attendance_on {
        let db = q.attendance_db(&state.repo);
        let rules = super::home_settings::attendance_rules(db).await;
        out["attendance"] =
            super::home_attendance::attendance_json(db, uid, rules.as_ref())
                .await?;
        out["attendance_milestones"] = rules
            .iter()
            .flat_map(|p| &p.milestones)
            .map(|(d, v)| serde_json::json!({ "day": d, "value": v }))
            .collect();
    } else {
        out["attendance"] = serde_json::json!({ "off": true });
        out["attendance_milestones"] = serde_json::json!([]);
    }
    let games_on = state.require_module("games").await.is_ok();
    super::home_settings::apply_wheel_access(&mut out, games_on, auth.class_id);
    Ok(ok(out))
}

/// 首页共享段全量重算（缓存未命中时）：公告 + 30 天资源统计 + 站点数据 + 娱乐流水 + 友链 + 排版
async fn home_shared_fresh(
    state: &web::Data<std::sync::Arc<AppState>>,
    today: chrono::NaiveDate,
) -> DomainResult<serde_json::Value> {
    let db = &state.repo.read_db;

    // 公告（home-news）：组装 + 视频白名单消毒在 home_news.rs（0190 拆出）
    let (news_json, latest_news_id) =
        super::home_news::home_news_json(db).await?;

    // 30 天新增资源统计（home-resource-stats）：普通 vs 官种
    let daily: Vec<(chrono::NaiveDate, i64, i64)> = sqlx::query_as(
        // 分桶轴必须是**站点日**（UTC+8）：`today` 用的就是站点日，
        // 而 PG 会话时区是 UTC——按 `created_at::date` 分桶，每根柱子
        // 与自己的标签错开 8 小时，北京 0-8 点窗口内「今日新增资源」
        // 恒显示 0（P-465 现网实测：站点今天已过审 2 枚，按站点日查
        // 桶取不到，那 14 枚挂在「昨天」那根柱子上）。
        "SELECT ((created_at AT TIME ZONE 'UTC') \
                + interval '8 hours')::date AS d, \
                count(*) FILTER (WHERE NOT official_tag) AS ordinary, \
                count(*) FILTER (WHERE official_tag) AS official \
         FROM torrents WHERE approval_status = 1 \
              AND created_at > now() - interval '30 days' \
         GROUP BY d ORDER BY d",
    )
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 在册口径同名录；status=1 是禁言，警告看 /admin/warned 的有效期。
    // 未验证按 guard_login，仅统计切到邮件验证模式后注册且待激活的会员。
    let vis = crate::repo::community::user_directory::member_visible("u");
    #[rustfmt::skip]
    let (
        users, torrents_n, peers, seeders, leechers, warned, banned, unverified,
    ): (
        i64, i64, i64, i64, i64, i64, i64, i64,
    ) = sqlx::query_as(&format!(
        "SELECT \
            (SELECT count(*) FROM users u WHERE {vis}), \
            (SELECT count(*) FROM torrents WHERE approval_status = 1), \
            (SELECT count(*) FROM snatches WHERE seeding OR leeching), \
            (SELECT count(*) FROM snatches WHERE seeding), \
            (SELECT count(*) FROM snatches WHERE leeching), \
            (SELECT count(*) FROM users u WHERE {vis} \
             AND u.warned_until > now()), \
            (SELECT count(*) FROM users WHERE status = 2 \
             AND username NOT LIKE 'deleted-%'), \
            (SELECT count(*) FROM users u WHERE {vis} \
             AND u.email_verified_at IS NULL AND u.created_at > \
               (SELECT updated_at FROM site_settings \
                WHERE name = 'registration_mode' AND value = 'email_verify'))",
    ))
    .fetch_one(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let (up_sum, down_sum, size_sum): (i64, i64, i64) = sqlx::query_as(
        "SELECT \
            (SELECT COALESCE(sum(uploaded),0)::bigint FROM users), \
            (SELECT COALESCE(sum(downloaded),0)::bigint FROM users), \
            (SELECT COALESCE(sum(size),0)::bigint FROM torrents \
             WHERE approval_status = 1)",
    )
    .fetch_one(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;

    // 只取转盘实际结算的奖品。不能把投票、其他游戏和购票扣款当作中奖。
    let (ratio_watch_threshold, wheel_minclass) =
        super::home_settings::dashboard_settings(state).await;
    let lucky: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT u.username, r.prize, r.spark FROM arcade_pool_rounds r \
         JOIN users u ON u.id = r.user_id \
         WHERE $1 AND r.game = 'wheel' AND r.value > 0 \
           AND u.status < 2 AND u.privacy <> 'strong' \
         ORDER BY r.id DESC LIMIT 15",
    )
    .bind(wheel_minclass.is_some())
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;

    // 0425 随机推荐（同类站对标 A-）：TABLESAMPLE SYSTEM 抽 12 颗活种
    // （seeders>0 的长尾曝光位）。SYSTEM 采样按页抽，可能不足 12——
    // 宁少勿假，前端按实际条数渲染。
    let random_picks: Vec<(i64, String, Option<String>, i64, Option<String>)> =
        sqlx::query_as(
            "SELECT id, name, small_descr, size::bigint, poster \
            FROM (SELECT id, name, small_descr, size, \
            media_info->>'poster' AS poster FROM torrents \
            TABLESAMPLE SYSTEM (0.8) \
            WHERE approval_status = 1 AND seeders > 0 \
            AND created_at < now() - interval '7 days' \
            LIMIT 12) r",
        )
        .fetch_all(db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    // 0425 热搜词云：90 天窗口 TOP 20（词表冷启动期可能为空，前端隐藏区块）
    // 「没有热搜」和「读不到热搜」不能同形：空表是合法的空，表不存在是事故。
    // P-461 实测这条原本一路 unwrap_or_default，把 0425 从未落地演成首页词云
    // 区块静默缺席——零报错、零账面。
    let hot_terms: Vec<(String, i64)> = sqlx::query_as(
        "SELECT term, hits FROM search_term_stats \
            WHERE last_at > now() - interval '90 days' \
            ORDER BY hits DESC, last_at DESC LIMIT 20",
    )
    .fetch_all(db)
    .await
    .inspect_err(|e| tracing::warn!(error = %e, "热搜词云读取失败"))
    .unwrap_or_default();

    // 友情链接：只公示**已通过审核**的那批。friend_links.status 有三态
    // （pending/active/hidden，0028 迁移带的 CHECK），而这条 SQL 原先不带
    // WHERE —— 会员刚提交的申请（POST /links/apply 写死 status='pending'）
    // 会在管理组看过之前就出现在首页对外展示，等于替站方把没审过的站点
    // 挂了出去。
    let links: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT name, url, title FROM ( \
           SELECT DISTINCT ON (url) name, url, title, sort, id \
           FROM friend_links WHERE status = 'active' \
           ORDER BY url, sort, id \
         ) q ORDER BY sort, id",
    )
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;

    Ok(serde_json::json!({
        "news": news_json,
        "latest_news_id": latest_news_id,
        "resource_stats": resource_stats(today, daily),
        "site_data": {
            "users": users, "torrents": torrents_n, "peers": peers,
            "seeders": seeders, "leechers": leechers,
            "warned": warned, "banned": banned, "unverified": unverified,
            "total_upload": up_sum, "total_download": down_sum,
            "total_size": size_sum,
        },
        "wheel_minclass": wheel_minclass,
        "lucky_draw": lucky.iter().map(|(u, prize, spark)| serde_json::json!({
            "user": u, "kind": if *spark > 0 { "magic" } else { "item" },
            "amount": spark, "prize": prize,
        })).collect::<Vec<_>>(),
        "friend_links": links.iter().map(|(n, u, t)| serde_json::json!({
            "name": n, "url": u, "title": t,
        })).collect::<Vec<_>>(),
        // 首页排版（0089）：site_settings.home_layout 原样透传（JSON 数组或空串），
        // 前端按 home_sections 清单解析（清单单源在后端，四审 L6）
        // 0425：随机推荐 + 热搜词云（同类站对标 A-）
        "random_picks": random_picks
         .iter().map(|(id, name, descr, size, poster)| serde_json::json!({
            "id": id, "name": name, "small_descr": descr,
            "size": size, "poster": poster,
        })).collect::<Vec<_>>(),
        "hot_searches": hot_terms.iter().map(|(t, h)| serde_json::json!({
            "term": t, "hits": h,
        })).collect::<Vec<_>>(),
        "home_layout": crate::http::home_layout_raw(db).await,
        "home_sections": crate::http::home_sections_json(),
        "ratio_watch_threshold": ratio_watch_threshold,
    }))
}

/// 30 × 24 小时的 SQL 窗口能覆盖 31 个自然日，汇总只计图中的 30 天。
fn resource_stats(
    today: chrono::NaiveDate,
    daily: Vec<(chrono::NaiveDate, i64, i64)>,
) -> serde_json::Value {
    let start = today - chrono::Duration::days(29);
    let mut days = [(0, 0); 30];
    for (date, ordinary, official) in daily {
        if let Some(day) = days.get_mut((date - start).num_days() as usize) {
            *day = (ordinary, official);
        }
    }
    let counts = days.map(|(o, f)| o + f);
    let avg7 = counts[22..29].iter().sum::<i64>() as f64 / 7.0;
    let series: Vec<_> = days
        .iter()
        .enumerate()
        .map(|(i, (o, f))| {
            serde_json::json!({
                "date": start + chrono::Duration::days(i as i64),
                "ordinary": o, "official": f, "total": counts[i],
            })
        })
        .collect();
    serde_json::json!({
        "today": counts[29], "avg7": (avg7 * 10.0).round() / 10.0,
        "total30": counts.iter().sum::<i64>(), "series": series,
    })
}

#[test]
fn home_stats_exclude_partial_31st_day_and_today_from_last_week() {
    let today = chrono::NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
    let days = [(30, 100, 1), (29, 3, 2), (7, 6, 1), (0, 2, 2)]
        .map(|(i, o, f)| (today - chrono::Duration::days(i), o, f));
    let stats = resource_stats(today, days.to_vec());
    assert_eq!(stats["series"][0]["date"], "2025-12-03");
    assert_eq!(stats["series"][29]["date"], "2026-01-01");
    assert_eq!(stats["today"], 4);
    assert_eq!(stats["avg7"], 1.0);
    assert_eq!(stats["total30"], 16);
}
