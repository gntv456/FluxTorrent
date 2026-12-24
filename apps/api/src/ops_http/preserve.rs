//! M19 保种区 + 插件总览 + 死种复活（列表/认领/我的）。
//! 从 ops_http.rs 按域拆出。

use actix_web::{get, post, web, HttpRequest, HttpResponse, Responder};
use serde::Deserialize;

use crate::dto::ok;
mod preserve_choice;
use self::preserve_choice::{norm_choice, SCOPES, STATUSES};
mod preserve_row;
mod preserve_stats;
pub(super) use self::preserve_row::PreserveRow;
mod claim;
pub use self::claim::preserve_claim;

use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

/// 保种区「移出宽限」证据：worker 出种时给该种挂 3 天免费促销（source=preserve_grace）。
/// `{j}` 处填 LATERAL 别名引用前缀。列表与计数共用，两处各写一份必然漂移。
const GRACE_JOIN: &str = "LEFT JOIN LATERAL \
     (SELECT p.ends_at FROM promotions p \
      WHERE p.source = 'preserve_grace' AND p.torrent_id = sp.torrent_id \
      ORDER BY p.ends_at DESC LIMIT 1) gr ON true";

/// 统计六格与列表同源：一枚保种行必须还指向一枚「过审可见」的种才数得进去。
/// 旧写法直接数 `seed_preserve` 全表——管理员把在保种驳回或回收之后，板块上
/// 「保种中」仍算它，而列表按 `approval_status = 1` 已经不出这一行（现网事务内
/// A/B：改一档驳回 → 统计 73、列表 72）。P-519。
const LISTED: &str = "JOIN torrents t ON t.id = sp.torrent_id \
                      AND t.approval_status = 1";

/// 站点日界（北京 0 点对应的 UTC 时刻），与 `auth_http/me_settings.rs`、
/// `admin_http/overview.rs` 同一份写法。旧「今日新增/今日移出」用滚动
/// `now() - interval '1 day'` ⇒ 早上九点看到的「今日」含昨天白天。P-520。
const SITE_TODAY: &str = "date_trunc('day', now() AT TIME ZONE \
                          'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'";

/// 四档视图判定片段，`{m}` 由调用方填占位符编号（列表/计数的参数序不同）。
/// in=在保全部（默认）、active=保种中（已认领）、grace=延续中（已移出但宽限未过）、
/// out=已移出（宽限已过或从未挂宽限）。
const VIEW_FILTER: &str = "(   ({m} = 'in' AND sp.exited_at IS NULL) \
     OR ({m} = 'active' AND sp.exited_at IS NULL \
         AND sp.claimed_by IS NOT NULL) \
     OR ({m} = 'grace' AND sp.exited_at IS NOT NULL \
         AND gr.ends_at > now()) \
     OR ({m} = 'out' AND sp.exited_at IS NOT NULL \
         AND (gr.ends_at IS NULL OR gr.ends_at <= now())))";

/// 保种区列表（同类站 requireseed.php 口径）：统计六格 + 筛选 + 分页 + 种子九列表格
#[get("/preserve")]
pub(super) async fn preserve_list(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    q: crate::http::Q<PreserveQuery>,
) -> DomainResult<impl Responder> {
    // P-518：这个口原先不验登录。同级口 /resurrections、/torrents、/forums、
    // /classes 匿名一律 401(2001)，而保种区对任何人回 200 加 73 条在保种的
    // 名称/大小/做种数/认领人用户名（RSC 走 next/headers 转发访客 Cookie，
    // 会员照旧可见，见 lib/api-client.ts:176）。
    let _auth = require_auth(&req, &state).await?;
    // 分页与全站列表同口径（dto::page_window 是 1 基）。此前这里按 0 基算 offset，
    // 客户端照惯例传 page=1 时翻到的是第二页——保种区首页整页空白，
    // 而 total 明明 >0。
    let page = q.page.unwrap_or(1).max(1);
    // 每页条数白名单（资源库同款 20/50/100；异常值回落 50）
    let per = match q.limit.unwrap_or(50).clamp(1, 100) {
        20 => 20i64,
        100 => 100i64,
        _ => 50i64,
    };
    let offset = crate::dto::page_offset(page, per);
    let kw = q
        .keyword
        .as_deref()
        .map(|k| crate::http::like_pattern(&k))
        .unwrap_or_else(|| "%".into());
    let category = q.category.filter(|&id| id != 0);
    // 审计修复（P1）：scope/status 筛选此前声明即弃（#[allow(dead_code)]），前端表单
    // 提交被静默忽略。接线：scope=official/general 过滤官种位；status 按认领/延续
    // 状态过滤（current=全部在保、active=已被认领延续、grace=移出宽限中、expired=已移出）。
    // P-287（10-14 实测）：`?status=not_a_status`、`?scope=9` 原先静默当没筛——
    // 正是种列表 P-279 那条病形在保种口的复现（会员打错值看到的是全量板面，
    // 以为筛选生效了）。改成白名单校验：空/未填=不筛，不认识=400 并说清可用值。
    let scope = norm_choice(q.scope.as_deref(), &SCOPES, "保种类型")?;
    let status = norm_choice(q.status.as_deref(), &STATUSES, "保种状态")?;
    let sc = scope.as_deref();
    let official_only = sc == Some("official");
    let general_only = sc == Some("general");
    // 视图档位（此前 grace 选中即被忽略、expired 走独立分支只回三列裸数组，
    // 前端按 {items,total,stats} 解构 → 选「已移出」整页 500）
    let mode = match status.as_deref() {
        Some("active") => "active",
        Some("grace") => "grace",
        Some("expired") => "out",
        _ => "in",
    };
    // 表头排序（2026-11-29 站长口径：与资源库完全同款）——用户串只用来
    // 查白名单，永不内插；缺省维持「在区按做种升序优先救最缺人的」旧口径。
    let sort = sort_of(q.sort.as_deref());

    // 促销角标：与前台列表/详情、worker 计费共用「逐维合并」片段（P-120 配套，
    // 旧写法在此内联两份按强度取最强档的子查询，多条促销并存时会与计费漂移）
    let ekind = crate::torrents::promo::col_kind(); // 0548 物化列
    let eends = crate::torrents::promo::col_ends();
    let rows = sqlx::query_as::<_, PreserveRow>(&format!(
        "SELECT sp.torrent_id, t.id AS id, t.info_hash, t.name, t.size, \
         t.seeders, t.leechers, t.times_completed, \
         t.small_descr, t.category_id, t.medium_id, t.grade_id, t.edition_id, \
         (SELECT count(*) FROM comments c \
          WHERE c.torrent_id = t.id) AS comments, \
         t.official_tag, t.sticky, t.anonymous, t.approval_status, \
         {ekind} AS promotion, \
         {eends} AS promotion_ends_at, \
         t.media_info->>'rating' AS rating, \
         t.media_info->>'poster' AS poster, \
         t.media_info->>'imdb_id' AS imdb_id, \
         CASE WHEN t.anonymous THEN NULL ELSE o.username END AS owner_name, \
         COALESCE(t.approved_at, t.created_at) AS created_at, \
         u.username AS claimed_by, \
         (SELECT COALESCE(json_agg(json_build_object( \
              'id', d.id, 'name', d.name, \
              'kind', d.kind, 'bg_color', d.bg_color, 'color', d.color) \
              ORDER BY d.sort DESC, d.id), '[]'::json) \
          FROM tags tg JOIN tag_dict d ON d.id = tg.tag_id \
          WHERE tg.torrent_id = t.id) AS tags \
             FROM seed_preserve sp \
             JOIN torrents t ON t.id = sp.torrent_id \
             LEFT JOIN users u ON u.id = sp.claimed_by \
             LEFT JOIN users o ON o.id = t.owner_id \
             {grace} \
             WHERE t.approval_status = 1 \
               AND (NOT $5::bool OR t.official_tag) \
               AND (NOT $6::bool OR NOT t.official_tag) \
               AND ($1::int IS NULL OR t.category_id = $1) \
               AND (t.name ILIKE $2 OR t.small_descr ILIKE $2) \
               AND {view} \
             ORDER BY {sort}, \
                      COALESCE(sp.exited_at, t.created_at) DESC, sp.torrent_id \
             LIMIT $3 OFFSET $4",
        grace = GRACE_JOIN,
        view = VIEW_FILTER.replace("{m}", "$7"),
        sort = sort,
    ))
    .bind(category)
    .bind(kw.as_str())
    .bind(per)
    .bind(offset)
    .bind(official_only)
    .bind(general_only)
    .bind(mode)
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;

    // 「共 N 条」与当前视图/筛选同源。此前 total 恒等于「全部在保」行数，
    // 与筛选结果无关——换一档筛选，计数就说谎。
    let total: i64 = sqlx::query_scalar(&format!(
        "SELECT count(*) FROM seed_preserve sp \
         JOIN torrents t ON t.id = sp.torrent_id \
         {grace} \
         WHERE t.approval_status = 1 \
           AND (NOT $1::bool OR t.official_tag) \
           AND (NOT $2::bool OR NOT t.official_tag) \
           AND ($3::int IS NULL OR t.category_id = $3) \
           AND (t.name ILIKE $4 OR t.small_descr ILIKE $4) AND {view}",
        grace = GRACE_JOIN,
        view = VIEW_FILTER.replace("{m}", "$5"),
    ))
    .bind(official_only)
    .bind(general_only)
    .bind(category)
    .bind(kw.as_str())
    .bind(mode)
    .fetch_one(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;

    let stats = self::preserve_stats::stats(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;

    // 利益前置（2026-11-15）：认领按钮直接标「每保满一天 +N」。
    // 与 worker 结算（preserve_settle）同一把尺、同一条 COALESCE——
    // 这里写 100、那边读 100 以外的值就是两张皮。
    let bonus_per_day: i64 = sqlx::query_scalar(
        "SELECT COALESCE((SELECT value FROM site_settings WHERE name = \
         'preserve_bonus_per_day')::bigint, 100)",
    )
    .fetch_one(&state.repo.db)
    .await
    .unwrap_or(100);

    Ok(ok(serde_json::json!({
        "items": rows,
        "total": total,
        "stats": {
            "preserving": stats.preserving, "continued": stats.continued,
            "official": stats.official,
            "general": (stats.preserving - stats.official).max(0),
            "today_in": stats.today_in, "today_out": stats.today_out,
        },
        "bonus_per_day": bonus_per_day,
        "page": page, "per_page": per,
    })))
}

// ============ M28 插件 ============

/// 插件清单（staff 可见）
#[get("/admin/plugins")]
pub(super) async fn plugins_overview(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::PLUGINS_MANAGE,
    )
    .await?;
    Ok(ok(serde_json::json!({
        "plugins": state.plugins.list(),
        "hooks": ["on_user_login", "on_torrent_upload", "on_seeding_milestone"],
    })))
}

// ============ 复活任务（0073，U3D Graveyard 口径） ============

#[derive(Deserialize)]
struct PreserveQuery {
    /// scope: all/official/general；status: current/active/grace/expired
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    category: Option<i32>,
    #[serde(default)]
    keyword: Option<String>,
    #[serde(default)]
    page: Option<i64>,
    /// 表头排序键（资源库同款 `_asc` 后缀反转）；缺省 = 救人优先旧口径
    #[serde(default)]
    sort: Option<String>,
    /// 每页条数（资源库同款白名单 20/50/100）
    #[serde(default)]
    limit: Option<i64>,
}

/// 保种区排序白名单（用户串只用来查表，永不内插；2026-11-29 与资源库
/// 表头排序同款：`_asc` 后缀反转，缺省维持「在区做种少者优先」旧口径）。
fn sort_of(sort: Option<&str>) -> String {
    let (key, asc) = match sort.map(str::trim) {
        Some(s) if s.ends_with("_asc") => (&s[..s.len() - 4], true),
        other => (other.unwrap_or(""), false),
    };
    let d = if asc { "ASC" } else { "DESC" };
    match key {
        "seeders" => format!("t.seeders {d}"),
        "leechers" => format!("t.leechers {d}"),
        "size" => format!("t.size {d}"),
        "completed" => format!("t.times_completed {d}"),
        "name" => format!("t.name {d}"),
        "comments" => format!(
            "(SELECT count(*) FROM comments c WHERE c.torrent_id = t.id) {d}"
        ),
        "created" => format!("COALESCE(t.approved_at, t.created_at) {d}"),
        _ => "CASE WHEN sp.exited_at IS NULL \
              THEN t.seeders ELSE 0 END ASC"
            .to_string(),
    }
}
