//! 卡牌系列的 SQL 唯一居所（FRAME §2：H 层不下沉 sqlx）。
//!
//! 词表本体见 0532_gacha_series.sql；卡绑定走 0228 预留列
//! gacha_cards.series_kind / series_value（series_kind='gacha_series'）。
//! 消费方：`gacha_http/series.rs`（卡册系列分组公示读侧，匿名可读）。

use crate::errors::{DomainError, DomainResult};
use crate::repo::Repo;

/// 启用中的系列行（repo 内部传输；http 侧投影 camelCase）。
#[derive(Debug, sqlx::FromRow)]
pub struct SeriesRow {
    pub id: i64,
    pub key: String,
    pub name: String,
    pub name_i18n: serde_json::Value,
}

pub async fn list_enabled(repo: &Repo) -> DomainResult<Vec<SeriesRow>> {
    Ok(sqlx::query_as(
        "SELECT id, key, name, name_i18n \
         FROM gacha_series WHERE enabled ORDER BY sort, id",
    )
    .fetch_all(&repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?)
}
