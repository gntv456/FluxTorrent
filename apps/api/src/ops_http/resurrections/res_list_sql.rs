//! 拯救区列表 SQL（2026-11-29 从 resurrections.rs 拆出守行数门）：
//! SELECT 列集合与排序白名单。行解码仍在 resurrections.rs（ResRow）。

use super::DEAD_TORRENT_CLAUSE;

/// 拯救区排序白名单（用户串只用来查表，永不内插——资源库同款口径）。
/// 支持资源库同款 `_asc` 后缀反转；缺省 =「最近有活动」倒序。
pub(super) fn sort_of(sort: Option<&str>) -> String {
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
        "created" => format!("t.created_at {d}"),
        _ => "COALESCE((SELECT max(s.last_seen_at) FROM snatches s \
              WHERE s.torrent_id = t.id), t.created_at)"
            .to_string(),
    }
}

/// 列表 SELECT（`$1`=limit `$2`=offset）：行字段与资源库 TorrentListItem
/// 拉齐 + 复活契约两字段；promotion 走 promo::effective_kind()。
pub(super) fn list_sql(ekind: &str, eends: &str, sort: &str) -> String {
    format!(
        "SELECT t.id AS torrent_id, t.id AS id, t.info_hash, t.name, \
         t.small_descr, t.size, t.seeders, t.leechers, t.times_completed, \
         t.category_id, t.medium_id, t.grade_id, t.edition_id, \
         t.official_tag, t.anonymous, t.sticky, t.approval_status, \
         (SELECT count(*) FROM comments c WHERE c.torrent_id = t.id) \
           AS comments, \
         (SELECT COALESCE(json_agg(json_build_object( \
              'id', d.id, 'name', d.name, 'kind', d.kind, \
              'bg_color', d.bg_color, 'color', d.color) \
              ORDER BY d.sort DESC, d.id), '[]'::json) \
          FROM tags tg JOIN tag_dict d ON d.id = tg.tag_id \
          WHERE tg.torrent_id = t.id) AS tags, \
         t.media_info->>'rating' AS rating, \
         t.media_info->>'poster' AS poster, \
         t.media_info->>'imdb_id' AS imdb_id, \
         CASE WHEN t.anonymous THEN NULL ELSE u.username END AS owner_name, \
         COALESCE(t.approved_at, t.created_at) AS created_at, \
         {ekind} AS promotion, \
         {eends} AS promotion_ends_at, \
         COALESCE((SELECT value::int FROM site_settings WHERE \
           name = 'resurrection_hours'), 240) AS required_hours, \
         COALESCE((SELECT value::bigint FROM site_settings WHERE \
           name = 'resurrection_reward'), 5000) AS reward_sparks \
         FROM torrents t \
         LEFT JOIN users u ON u.id = t.owner_id \
         WHERE t.approval_status = 1 AND {dead} \
           AND NOT EXISTS (SELECT 1 FROM resurrections r \
                WHERE r.torrent_id = t.id) \
         ORDER BY {sort}, t.id DESC \
         LIMIT $1 OFFSET $2",
        dead = DEAD_TORRENT_CLAUSE,
        ekind = ekind,
        eends = eends,
        sort = sort,
    )
}

/// 计数（与列表同谓词：过审 + 死种 + 未占用复活槽）
pub(super) fn count_sql() -> String {
    format!(
        "SELECT count(*) FROM torrents t \
         WHERE t.approval_status = 1 AND {dead} \
           AND NOT EXISTS (SELECT 1 FROM resurrections r \
                WHERE r.torrent_id = t.id)",
        dead = DEAD_TORRENT_CLAUSE
    )
}
