//! 站型包应用（向导）。
//! 从 staff_http.rs 按域拆出；物化事务体在 pack_core.rs（setup 向导与此端点共用，
//! 二审 G6：消除「向导只做半套 apply」的双口径）。

use super::sitetype::SiteTypePack;
use actix_web::{post, web, HttpRequest, Responder};

use super::pack_types::ApplyPackBody;
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

// ============ staffpanel 管理工具（同类站 faqmanage/modrules/catmanage/bans/massmail 口径） ============

/// 应用类型包（sysop）：重建分类 + 写 site_type/site_name + 更新模块开关
#[post("/admin/site-type-packs/apply")]
pub async fn site_type_pack_apply(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<ApplyPackBody>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    crate::authz::require_perm(
        &state,
        &auth,
        crate::authz::perm::SITEPACKS_MANAGE,
    )
    .await?;
    let mode = body.mode.as_deref().unwrap_or("replace");
    if !["replace", "merge"].contains(&mode) {
        return Err(DomainError::Validation("mode 需为 replace/merge".into()));
    }
    let pack: Option<SiteTypePack> = sqlx::query_as(
        "SELECT code, name, description, brand, categories, modules, \
         sort, sections, tags, tagline, subtitle_kind, terms, home_sections \
         FROM site_type_packs WHERE code = $1",
    )
    .bind(&body.code)
    .fetch_optional(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some(pack) = pack else {
        return Err(DomainError::Validation("类型包不存在".into()));
    };

    // 登录页标语（0145 覆盖语义 / 二审 G7a 修复）：仅当当前值为空、或等于
    // 「任一预置包默认」时才重置——站长自定义值不再被 apply 无声清空。
    // 置空后 site-profile 会动态 JOIN 新站型包默认，即刻跟随新站型。
    sqlx::query(
        "UPDATE site_settings SET value = '', updated_at = now() \
         WHERE name = 'site_tagline' AND ( \
           value = '' OR value = ANY(ARRAY(SELECT tagline FROM site_type_packs \
             WHERE tagline IS NOT NULL AND tagline <> '')))",
    )
    .execute(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;

    // G21：apply 前抓全量状态快照（回滚基线）与 diff 预览（回看），成功后落台账
    let snapshot = super::pack_snapshot::collect_state(&state.repo.db).await?;
    let (_, changes) =
        super::pack_snapshot::diff_preview(&state.repo.db, &pack).await?;

    let (added, extras) =
        super::pack_core::apply_pack_full(&state.repo.db, &pack, mode).await?;
    // 分类、分区维度和标签已提交，不等后续独立的术语与台账写入。
    crate::admin_p3_http::invalidate_section_dict_cache(&state).await;
    // 术语段（0206）：NULL = 本包不声明 → 不动站方词汇表；数组 = 覆盖式重建。
    // 与 apply_pack_extras 一样落在主事务之外（都是「按包声明重建一张表」）。
    let terms_applied =
        super::pack_terms::apply_pack_terms(&state.repo.db, &pack).await?;
    crate::cfgver::bump(state.get_ref(), "terms").await;
    // 台账计数：extras 形状是 Vec<(kind, applied)>，转对象便于前端直读
    let extras_map: serde_json::Map<String, serde_json::Value> = extras
        .iter()
        .map(|(k, v)| (k.clone(), serde_json::json!(v)))
        .collect();
    let counts = serde_json::json!({
        "categories": added,
        "terms": terms_applied,
        "extras": extras_map,
    });
    let apply_id: i64 = sqlx::query_scalar(
        "INSERT INTO site_pack_applies (pack_code, pack_name, mode, changes, \
         counts, snapshot, applied_by) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, \
         $6::jsonb, $7) RETURNING id",
    )
    .bind(&pack.code)
    .bind(&pack.name)
    .bind(mode)
    .bind(serde_json::Value::Array(changes).to_string())
    .bind(counts.to_string())
    .bind(snapshot.to_string())
    .bind(auth.id)
    .fetch_one(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 模块开关进程缓存失效（apply 改 module_* 后立即生效，不等 30s TTL）
    state.module_flags.invalidate().await;
    crate::cfgver::bump(state.get_ref(), "modules").await;
    // 首页共享段含 home_layout/site_profile（TTL 300s 写失效式）：apply
    // 可能改了排版与站点档案，与保存端点同口径立即失效，不等 5 分钟
    crate::http::invalidate_home_cache(&state).await;
    // site-profile 同批失效：apply 换站型会改 site_type/分类/模块开关
    crate::staff_http::invalidate_site_profile_cache(&state).await;
    crate::cfgver::bump(state.get_ref(), "home").await;
    state
        .repo
        .audit(Some(auth.id), "site_type_pack_apply", Some(apply_id))
        .await;
    Ok(ok(serde_json::json!({ "applied": pack.code, "mode": mode,
            "categories": added, "extras": extras,
            "terms_applied": terms_applied, "apply_id": apply_id })))
}
