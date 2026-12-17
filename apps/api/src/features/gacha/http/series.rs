//! GET /gacha/series — 卡册系列词表（公示面口径：匿名可读、只读）。
//! 词表与绑定语义见 `crate::repo::gacha_series` 头注与 0532 迁移；卡绑定经
//! /gacha/cards 与 /gacha/me 的 seriesValue 透传列下发，本端点只给词表。

use actix_web::{get, web, HttpResponse};
use serde_json::json;

use crate::dto::ok;
use crate::errors::DomainResult;
use crate::repo::gacha_series as series_repo;
use crate::state::AppState;

type Db = web::Data<std::sync::Arc<AppState>>;

#[get("/gacha/series")]
pub(super) async fn gacha_series_list(state: Db) -> DomainResult<HttpResponse> {
    let rows = series_repo::list_enabled(&state.repo).await?;
    let body = json!(rows
        .iter()
        .map(|r| {
            json!({
                "id": r.id, "key": r.key, "name": r.name,
                "nameI18n": r.name_i18n,
            })
        })
        .collect::<Vec<_>>());
    Ok(ok(body))
}
