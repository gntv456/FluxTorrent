//! 保种区列表行结构（2026-11-29 从 preserve.rs 拆出守行数门）。

#[derive(sqlx::FromRow, serde::Serialize)]
pub(in crate::ops_http) struct PreserveRow {
    torrent_id: i64,
    #[serde(rename = "id")]
    id: i64,
    info_hash: String,
    name: String,
    size: i64,
    seeders: i32,
    claimed_by: Option<String>,
    // 资源库行同构字段（保种区列表复用 TorrentTr / TorrentListViews 渲染）
    small_descr: Option<String>,
    category_id: i32,
    medium_id: Option<i32>,
    grade_id: Option<i32>,
    edition_id: Option<i32>,
    leechers: i32,
    times_completed: i32,
    comments: i64,
    #[serde(rename = "official")]
    official_tag: bool,
    sticky: bool,
    anonymous: bool,
    approval_status: i16,
    promotion: Option<String>,
    promotion_ends_at: Option<chrono::DateTime<chrono::Utc>>,
    rating: Option<String>,
    poster: Option<String>,
    imdb_id: Option<String>,
    owner_name: Option<String>,
    created_at: chrono::DateTime<chrono::Utc>,
    tags: Option<serde_json::Value>,
}
