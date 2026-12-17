//! 作品聚合 SQL（资源页「作品聚合」视图 + 作品详情）。
//!
//! 背景：影视站/资料库的门面是「一部作品 + 它的多个版本」，而库里只有
//! 种子（`torrents`）。作品层不新建实体（本轮口径：自动聚合）：
//!
//! 1. 有 `group_id` 的种子按组走（0069 聚合组，站务显式归组，最可信）；
//! 2. 其余按**归一化标题**兜底：切掉「｜」后的副题、方括号后缀、年份之后的
//!    发行串（2160p/WEB-DL/x265/S01…），小写 + md5 作为稳定键。
//!
//! 键形如 `g12`（组）/ `n<hash>`（标题），两者都自带前缀，永不相撞。
//! 前端拿到的 key 可直接回拼 `/api/v1/works/{key}`。
//!
//! 0574 起作品键是物化列 `torrents.work_key`：求值收在库里的
//! `work_key_of()` 一把尺（迁移文件），由触发器在 name / imdb_id / media_info /
//! group_id 变化时维护——写 torrents 的入口在册 32 个文件，逐处挂必漏。
//! 此前这里是全表逐行求值的 CASE 表达式（0548 实测 642k blocks/call、2.6s），
//! 现在走 `idx_torrents_work_key`。键的**口径**逐字未变，只是求值点从读路径
//! 挪到了写路径。

/// 归一化作品键表达式（对 `t` 别名求值）：读物化列。
///
/// 口径（优先级 group > imdb > tmdb > douban > 标题归一化）见迁移 0574 的
/// `work_key_of()`；这里是唯一的 Rust 侧引用点，列表/详情/行查询共用。
pub(crate) fn wk_expr() -> &'static str {
    WK
}

/// 作品条目缓存列（work_meta 0399）：作品页零外呼读缓存；缺行给 null 对象，
/// 前端按 `meta.source` 判有无（缺了回落 media_info/descr 口径）。
const META_SEL: &str = "jsonb_build_object(\
   'name', wm.name, 'year', wm.year, 'rating', wm.rating, \
   'runtime', wm.runtime, 'region', wm.region, 'director', wm.director, \
   'cast_list', wm.cast_list, 'genres', wm.genres, 'poster', wm.poster, \
   'synopsis', wm.synopsis, 'source', wm.source) AS meta";
const META_JOIN: &str = "LEFT JOIN work_meta wm ON wm.key = a.wk";
/// 物化列（0574）。`wk_expr()` 是唯一对外口，见模块头注。
pub(super) const WK: &str = "t.work_key";

/// 作品列表（分页）。筛选谓词与列表侧共用槽位：
/// `$1` 分类数组 / `$2` 官种 / `$3-$21` 高级筛选 / `$22` limit / `$23` offset。
/// 筛选先落到 matched（作品键集合），再取该作品的全部过审种子聚合——
/// 作品级筛选不应把同一部片的其它版本从卡里切掉。
pub(super) fn list_sql(
    sort: &str,
    filter: &crate::torrents::TorrentFilter,
    sec_sql: &str,
    search_pred: &str,
    viewer: i64,
) -> String {
    format!(
        r#"
WITH matched AS (
  SELECT DISTINCT {wk} AS wk
    FROM torrents t
    LEFT JOIN users u ON u.id = t.owner_id
   WHERE t.approval_status = 1
     {filters}
),
src AS (
  SELECT t.id, t.name, t.category_id, t.size, t.seeders, t.leechers,
         t.times_completed, t.created_at, t.small_descr, t.descr,
         t.media_info, t.group_id, t.imdb_id, t.rating, {wk} AS wk
    FROM torrents t
   WHERE t.approval_status = 1
     AND {wk} IN (SELECT wk FROM matched)
),
agg AS (
  SELECT wk,
         count(*)::bigint          AS torrents,
         sum(seeders)::bigint       AS seeders,
         sum(leechers)::bigint      AS leechers,
         sum(size)::bigint          AS size,
         sum(times_completed)::bigint AS completed,
         max(created_at)            AS latest_at,
         max(id)                    AS top_id
    FROM src GROUP BY wk
),
rep AS (
  SELECT DISTINCT ON (wk) wk, id, name, small_descr, descr, category_id,
         media_info->>'poster' AS poster,
         rating::text AS rating,
         COALESCE(NULLIF(imdb_id, ''), media_info->>'imdb_id') AS imdb_id,
         media_info->>'tmdb_id' AS tmdb_id,
         media_info->>'tmdb_url' AS tmdb_url,
         media_info->>'douban_id' AS douban_id
    FROM src
   ORDER BY wk, (media_info->>'poster') IS NOT NULL DESC,
            created_at DESC, id DESC
)
SELECT a.wk AS key, COALESCE(NULLIF(wm.name, ''), r.name) AS name,
       r.poster,
       -- 0501 评分改活源：wm.rating（TMDB/豆瓣）优先，死键回落
       COALESCE(wm.rating::text, r.rating) AS rating, r.category_id,
       r.small_descr AS synopsis, r.descr AS detail,
       r.imdb_id, r.tmdb_id, r.tmdb_url, r.douban_id,
       a.torrents, a.seeders, a.leechers,
       a.size, a.latest_at, a.top_id,
       COALESCE(wm.year,
                (substring(r.name from '((19|20)[0-9]{{2}})'))::int
       ) AS year,
       (SELECT COALESCE(json_agg(json_build_object(
            'id', d.id, 'name', d.name, 'kind', d.kind,
            'bg_color', d.bg_color, 'color', d.color)
            ORDER BY d.sort DESC, d.id), '[]'::json)
           FROM tags tg JOIN tag_dict d ON d.id = tg.tag_id
          WHERE tg.torrent_id = a.top_id) AS tags,
       {meta_sel}
  FROM agg a JOIN rep r ON r.wk = a.wk
  {meta_join}
 ORDER BY {sort}
 LIMIT $22 OFFSET $23"#,
        wk = WK,
        filters = super::works_filter::filter_sql(
            filter,
            sec_sql,
            search_pred,
            viewer
        ),
        meta_sel = META_SEL,
        meta_join = META_JOIN,
        sort = sort
    )
}

/// 作品计数（与列表同口径：相同筛选后的作品键数）。
pub(super) fn count_sql(
    filter: &crate::torrents::TorrentFilter,
    sec_sql: &str,
    search_pred: &str,
    viewer: i64,
) -> String {
    format!(
        r#"
WITH matched AS (
  SELECT DISTINCT {wk} AS wk
    FROM torrents t
    LEFT JOIN users u ON u.id = t.owner_id
   WHERE t.approval_status = 1
     {filters}
)
SELECT count(*)::bigint FROM matched"#,
        wk = WK,
        filters = super::works_filter::filter_sql(
            filter,
            sec_sql,
            search_pred,
            viewer
        )
    )
}

/// 单个作品（`$1` = 作品键）——详情页头部用，字段与列表同形。
pub(super) fn one_sql() -> String {
    format!(
        r#"
WITH src AS (
  SELECT t.id, t.name, t.category_id, t.size, t.seeders, t.leechers,
         t.created_at, t.small_descr, t.descr, t.media_info, t.group_id,
         t.imdb_id, t.rating, {wk} AS wk
    FROM torrents t
   WHERE t.approval_status = 1
     AND {wk} = $1
),
agg AS (
  SELECT wk, count(*)::bigint AS torrents, sum(seeders)::bigint AS seeders,
         sum(leechers)::bigint AS leechers, sum(size)::bigint AS size,
         max(created_at) AS latest_at, max(id) AS top_id
    FROM src GROUP BY wk
),
rep AS (
  SELECT DISTINCT ON (wk) wk, id, name, small_descr, descr, category_id,
         media_info->>'poster' AS poster,
         rating::text AS rating,
         COALESCE(NULLIF(imdb_id, ''), media_info->>'imdb_id') AS imdb_id,
         media_info->>'tmdb_id' AS tmdb_id,
         media_info->>'tmdb_url' AS tmdb_url,
         media_info->>'douban_id' AS douban_id
    FROM src
   ORDER BY wk, (media_info->>'poster') IS NOT NULL DESC,
            created_at DESC, id DESC
)
SELECT a.wk AS key, COALESCE(NULLIF(wm.name, ''), r.name) AS name,
       r.poster,
       COALESCE(wm.rating::text, r.rating) AS rating, r.category_id,
       r.small_descr AS synopsis, r.descr AS detail,
       r.imdb_id, r.tmdb_id, r.tmdb_url, r.douban_id,
       a.torrents, a.seeders, a.leechers,
       a.size, a.latest_at, a.top_id,
       COALESCE(wm.year,
                (substring(r.name from '((19|20)[0-9]{{2}})'))::int
       ) AS year,
       (SELECT COALESCE(json_agg(json_build_object(
            'id', d.id, 'name', d.name, 'kind', d.kind,
            'bg_color', d.bg_color, 'color', d.color)
            ORDER BY d.sort DESC, d.id), '[]'::json)
           FROM tags tg JOIN tag_dict d ON d.id = tg.tag_id
          WHERE tg.torrent_id = a.top_id) AS tags,
       {meta_sel}
  FROM agg a JOIN rep r ON r.wk = a.wk
  {meta_join}"#,
        wk = WK,
        meta_sel = META_SEL,
        meta_join = META_JOIN
    )
}

/// 相关推荐（`$1` 分类 / `$2` 排除的作品键）：同分类热门，按做种倒序。
/// 返回仍是作品粒度（先按作品聚合再取前 N），避免推荐位里出现同一片的
/// 三个版本占满三格。
pub(super) fn related_sql() -> String {
    format!(
        r#"
WITH src AS (
  SELECT t.id, t.name, t.category_id, t.size, t.seeders, t.leechers,
         t.created_at, t.media_info,
         {wk} AS wk
    FROM torrents t
   WHERE t.approval_status = 1
     AND t.category_id = $1
),
agg AS (
  SELECT wk, count(*)::bigint AS torrents, sum(seeders)::bigint AS seeders,
         sum(leechers)::bigint AS leechers, sum(size)::bigint AS size,
         max(created_at) AS latest_at, max(id) AS top_id
    FROM src GROUP BY wk
),
rep AS (
  SELECT DISTINCT ON (wk) wk, name, category_id,
         media_info->>'poster' AS poster
    FROM src ORDER BY wk, created_at DESC, id DESC
)
SELECT a.wk AS key, COALESCE(NULLIF(wm.name, ''), r.name) AS name,
       r.poster, r.category_id, a.torrents,
       a.seeders, a.leechers, a.size, a.latest_at, a.top_id,
       COALESCE(wm.year,
                (substring(r.name from '((19|20)[0-9]{{2}})'))::int
       ) AS year,
       NULL::text AS rating, NULL::text AS synopsis,
       NULL::text AS detail, NULL::text AS imdb_id,
       NULL::text AS tmdb_id, NULL::text AS tmdb_url,
       NULL::text AS douban_id,
       '[]'::json AS tags,
       {meta_sel}
  FROM agg a JOIN rep r ON r.wk = a.wk
  {meta_join}
 WHERE a.wk <> $2
 ORDER BY a.seeders DESC, a.latest_at DESC
 LIMIT 6"#,
        wk = WK,
        meta_sel = META_SEL,
        meta_join = META_JOIN
    )
}

/// 归一化标题表达式（0424 P1-2 抽出）：种名去「｜之后/前导标签」的纯片名——
/// 作品订阅用它与 WK 的 n-键同一段前导括号归一，两侧不各写一份。
pub(super) fn title_expr() -> &'static str {
    r#"COALESCE(NULLIF(regexp_replace(
             split_part(split_part(t.name, '｜', 1), '|', 1),
             '^\s*(?:[\[\(（【][^\]\)）】]*[\]\)）】]\s*)+', ''), ''),
             t.name)"#
}
