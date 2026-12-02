//! 后台卡牌内容编辑：GET /admin/gacha/cards + PUT /admin/gacha/cards/{id}。
//! 权限 `fun.manage`（娱乐屋管理，与 donate_admin 口径同级）；可编辑面=
//! 文案与上架位五项（art_asset/name/name_i18n/enabled/sort），稀有度与
//! 经济参数联动奖池档位权重（0533 逐卡展开），走 SQL/内容包不开编辑口。
//! 2026-11-30 站长拍板破 admin-gacha 头注释「不做编辑器」例，仅限本五项。

use actix_web::{get, put, web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::authz;
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::repo::gacha_cards as cards_repo;
use crate::state::AppState;

type Db = web::Data<std::sync::Arc<AppState>>;

#[get("/admin/gacha/cards")]
pub(super) async fn gacha_admin_cards(
    state: Db,
    req: HttpRequest,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    authz::require_perm(&state, &auth, authz::perm::FUN_MANAGE).await?;
    let rows = cards_repo::list_all(&state.repo).await?;
    let body = json!(rows
        .iter()
        .map(|r| {
            json!({
                "id": r.id, "key": r.key, "name": r.name,
                "nameI18n": r.name_i18n, "rarity": r.rarity,
                "seriesValue": r.series_value, "artAsset": r.art_asset,
                "enabled": r.enabled, "sort": r.sort,
            })
        })
        .collect::<Vec<_>>());
    Ok(ok(body))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
// deny_unknown_fields（2026-12-01 审计 A17）：可编辑面只有这五项，稀有度与
// 经济参数联动奖池权重、不在编辑范围。旧写法多带的键被静默忽略——站长
// 在面板里改了 `rarity` 看到 200 会以为改成功了，实际一个字没落地。
struct CardPatch {
    name: String,
    name_i18n: serde_json::Value,
    art_asset: Option<String>,
    enabled: bool,
    sort: i32,
}

fn validate(p: &CardPatch) -> DomainResult<()> {
    let name = p.name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(DomainError::Validation("name 需 1~80 字".into()));
    }
    let i18n = p
        .name_i18n
        .as_object()
        .ok_or(DomainError::Validation("name_i18n 需为 JSON 对象".into()))?;
    for (k, v) in i18n {
        if !matches!(k.as_str(), "zh-CN" | "zh-TW" | "en" | "ja") {
            return Err(DomainError::Validation(
                "name_i18n 键仅支持 zh-CN/zh-TW/en/ja".into(),
            ));
        }
        if !v.is_string() {
            return Err(DomainError::Validation(
                "name_i18n 值需为字符串".into(),
            ));
        }
    }
    if let Some(a) = &p.art_asset {
        let a = a.trim();
        if a.is_empty() {
            return Err(DomainError::Validation(
                "art_asset 置空请显式传 null".into(),
            ));
        }
        if a.len() > 300
            || !(a.starts_with("https://") || a.starts_with("http://"))
        {
            return Err(DomainError::Validation(
                "art_asset 需 http(s) 直链且 ≤300 字符".into(),
            ));
        }
    }
    if !(0..=9999).contains(&p.sort) {
        return Err(DomainError::Validation("sort 需 0~9999".into()));
    }
    Ok(())
}

#[put("/admin/gacha/cards/{id}")]
pub(super) async fn gacha_admin_card_update(
    state: Db,
    req: HttpRequest,
    path: web::Path<i64>,
    body: web::Json<CardPatch>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    authz::require_perm(&state, &auth, authz::perm::FUN_MANAGE).await?;
    validate(&body)?;
    let id = path.into_inner();
    let art = body
        .art_asset
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let n = cards_repo::update_content(
        &state.repo,
        id,
        body.name.trim(),
        &body.name_i18n,
        art,
        body.enabled,
        body.sort,
    )
    .await?;
    if n == 0 {
        return Err(DomainError::NotFound(id));
    }
    // 上架位/文案改动必须留痕（2026-12-01 管理员视角审计）：`enabled=false`
    // 等于把卡从池子里撤掉，玩家手里的卡随之不可分解/升级，此前审计链
    // 里留不下任何记录，事后问「谁下架的」无从查起。
    state
        .repo
        .audit_detail(
            Some(auth.id),
            "gacha.card.update",
            Some(id),
            None,
            Some(serde_json::json!({
                "enabled": body.enabled,
                "sort": body.sort,
                "name": body.name.trim(),
            })),
        )
        .await;
    Ok(ok(json!({ "updated": n, "id": id })))
}
