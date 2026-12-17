//! 抽卡卡牌内容的 SQL 唯一居所（FRAME §2：H 层不下沉 sqlx）。
//!
//! 消费方：`gacha_http/admin_cards.rs`（后台卡牌内容编辑，2026-11-30 站长
//! 拍板破 admin-gacha 头注释「不做编辑器」例）。口径：本模块只管「文案与
//! 上架位」五项（art_asset/name/name_i18n/enabled/sort）；稀有度与经济参数
//! （rarity/synth_shards/dupe_shards/lv_*）联动奖池档位权重，仍走 SQL/
//! 内容包，不开编辑口。

use crate::repo::Repo;
use crate::errors::{DomainError, DomainResult};

/// 后台卡牌行（repo 内部传输；http 侧投影 camelCase）。
#[derive(Debug, sqlx::FromRow)]
pub struct AdminCardRow {
    pub id: i64,
    pub key: String,
    pub name: String,
    pub name_i18n: serde_json::Value,
    pub rarity: String,
    pub series_value: Option<i64>,
    pub art_asset: Option<String>,
    pub enabled: bool,
    pub sort: i32,
}

pub async fn list_all(repo: &Repo) -> DomainResult<Vec<AdminCardRow>> {
    Ok(sqlx::query_as(
        "SELECT id, key, name, name_i18n, rarity, series_value, \
         art_asset, enabled, sort \
         FROM gacha_cards ORDER BY sort, id",
    )
    .fetch_all(&repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?)
}

/// 编辑口更新：只动文案与上架位五项；0 行受影响 = 卡不存在。
pub async fn update_content(
    repo: &Repo,
    id: i64,
    name: &str,
    name_i18n: &serde_json::Value,
    art_asset: Option<&str>,
    enabled: bool,
    sort: i32,
) -> DomainResult<u64> {
    Ok(sqlx::query(
        "UPDATE gacha_cards \
         SET name = $2, name_i18n = $3, art_asset = $4, \
             enabled = $5, sort = $6 \
         WHERE id = $1",
    )
    .bind(id)
    .bind(name)
    .bind(name_i18n)
    .bind(art_asset)
    .bind(enabled)
    .bind(sort)
    .execute(&repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected())
}
