//! 相似推荐（2026-10-08 二轮实证缺口 P1）：详情页"相关种子"。
//!
//! 对标 UNIT3D（TMDB 关联）/ Gazelle（标签投票）。本项目低成本版：
//! 按「同版本组 > 同标签交集 > 标题相似 / 同分类」打分，排除自身与未过审，
//! 取前 N 条。理由：PT 场景同一作品多版本天然同组（0069 torrent_groups），
//! 标签人工标注质量高；trgm 相似作兜底。
//!
//! 不做个性化矩阵（成本高、冷启动差），保守命中即可；后续可叠 user 协同。
//!
//! ## 性能设计（2026-10-08 二轮加固）
//!
//! 候选集用 **UNION ALL 三段**而非裸 OR：
//! - 裸 `A OR B OR C` 会让规划器放弃所有索引（任一段不可索引则整体 SeqScan，
//!   实测确为 `Seq Scan on torrents`）；
//! - 拆开后各段独立可走索引：同组走 `torrents.group_id`、trgm 走
//!   `idx_torrents_name_trgm`（gin_trgm_ops）。
//!
//! trgm 段必须用 **`%` 运算符**粗筛——`similarity(x,y) > 0.25` 这种函数调用
//! **永远用不上 GIN 索引**（索引只能匹配 `%` 这类操作符）。两者叠加：
//! `%` 走索引取候选，`similarity()` 精排。
//!
//! **分类候选上限** `CAT_CAND`：大站某分类可达数万条，不能全量入候选。
//! 同分类只取「做种数最高」的前 200 条参与打分（推荐位本就偏好热门）。
//! 同标签同理限 `TAG_CAND`。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 同分类候选上限：只取热门（seeders 高）前 N 条参与打分。
const CAT_CAND: i64 = 200;
/// 同标签候选上限。
const TAG_CAND: i64 = 200;
/// trgm 候选上限。
const TRGM_CAND: i64 = 200;

/// 相关种子轻量行（不拖 TorrentRow 全字段：推荐位只需标题/体积/做种/促销）。
#[derive(serde::Serialize, sqlx::FromRow)]
pub struct RelatedRow {
    pub id: i64,
    pub name: String,
    pub small_descr: Option<String>,
    pub category_id: i32,
    pub size: i64,
    pub seeders: i32,
    pub leechers: i32,
    pub promotion: Option<String>,
    pub poster: Option<String>,
    pub times_completed: i32,
    pub group_id: Option<i64>,
    pub subtitle_group: Option<String>,
}

/// 打分取相关种子。
///
/// 权重（越相关分越高）：
///   同作品（强证据键相同）   +100 —— 0574 起覆盖同 IMDb/TMDB/豆瓣的版本
///                                     （g/i/m/d* 键）；标题归一化键 n* 不算，
///                                     它剥了年份，同名不同年会撞键
///   同分类                     +3
///   同标签交集                 +10 × 交集数（上限 30）
///   标题 trgm 相似（>0.25）     +round(similarity × 20)
/// 排序按 score DESC, seeders DESC, id DESC。
pub async fn list_related(
    db: &PgPool,
    id: i64,
    limit: i64,
) -> DomainResult<Vec<RelatedRow>> {
    let limit = limit.clamp(1, 20);
    // 促销角标与列表/详情/后台/计费共用同一份「按维度合成」片段
    // （P-121：旧写法 `ORDER BY p.id DESC LIMIT 1` 取最新一条，
    // 同一粒子多条促销时相关推荐的角标能与详情页不一致）
    let ekind = super::promo::col_kind(); // 0548 物化列
    let sql = format!(
        r#"
        WITH base AS (
            SELECT t.id, t.name, t.category_id, t.group_id, t.work_key
              FROM torrents t WHERE t.id = $1
        ),
        base_tags AS (
            SELECT tt.tag_id FROM tags tt WHERE tt.torrent_id = $1
        ),
        /* 候选集：四段 UNION ALL，各段独立可走索引 */
        cand AS (
            /* ⓪ 同作品（0574 物化键）：同 IMDb/TMDB/豆瓣/标题归一化的其它版本。
               走 idx_torrents_work_key；组键 g* 也在这里，① 与它重叠——保留作
               冗余防线（UNION 去重，不多算分） */
            SELECT t.id FROM torrents t, base b
             WHERE b.work_key IS NOT NULL AND t.work_key = b.work_key
               AND t.id <> $1 AND t.approval_status = 1
            UNION
            /* ① 同版本组 */
            SELECT t.id FROM torrents t, base b
             WHERE b.group_id IS NOT NULL AND t.group_id = b.group_id
               AND t.id <> $1 AND t.approval_status = 1
            UNION
            /* ② 同标签（限热门前 N，避免大站标签爆量） */
            SELECT t.id FROM (
                SELECT t.id FROM torrents t
                 WHERE t.approval_status = 1 AND t.id <> $1
                   AND EXISTS (
                     SELECT 1 FROM tags tg
                      WHERE tg.torrent_id = t.id
                        AND tg.tag_id IN (SELECT tag_id FROM base_tags))
                 ORDER BY t.seeders DESC LIMIT $2
            ) t
            UNION
            /* ③ 标题 trgm：`%` 走 GIN 索引粗筛，similarity 精筛 */
            SELECT t.id FROM (
                SELECT t.id FROM torrents t, base b
                 WHERE t.approval_status = 1 AND t.id <> $1
                   AND t.name % b.name
                   AND similarity(t.name, b.name) > 0.25
                 LIMIT $3
            ) t
            UNION
            /* ④ 同分类：只取热门前 N（大站分类可达数万条） */
            SELECT t.id FROM (
                SELECT t.id FROM torrents t, base b
                 WHERE t.category_id = b.category_id
                   AND t.approval_status = 1 AND t.id <> $1
                 ORDER BY t.seeders DESC LIMIT $4
            ) t
        ),
        scored AS (
            SELECT t.id, t.name, t.small_descr, t.category_id, t.size,
                   t.seeders, t.leechers, t.times_completed,
                   t.group_id, t.media_info->>'poster' AS poster,
                   (SELECT string_agg(d.name, ', ' ORDER BY d.name)
                      FROM torrent_sections ts
                      JOIN section_dict d ON d.id = ts.dict_id
                     WHERE ts.torrent_id = t.id
                       AND ts.kind = 'subtitle_group') AS subtitle_group,
                   {ekind} AS promotion,
                   (
                     /* +100 = 「同一作品」，只认强证据：人工归组（g*）或外部条目
                        ID（i/m/d*）。标题归一化键（n*）**不配**——它把年份剥掉了，
                        同名不同年的两部片会撞同一个键，当成同一作品推荐是误判；
                        同名片已经有下面那条 trgm 相似度在给分（2026-12-17 审查） */
                     CASE WHEN b.work_key IS NOT NULL
                               AND t.work_key = b.work_key
                               AND b.work_key NOT LIKE 'n%'
                          THEN 100 ELSE 0 END
                     + CASE WHEN t.category_id = b.category_id
                            THEN 3 ELSE 0 END
                     + LEAST(30, 10 * (
                         SELECT count(*) FROM tags tt
                          WHERE tt.torrent_id = t.id
                            AND tt.tag_id IN (SELECT tag_id FROM base_tags)
                       ))
                     + CASE WHEN similarity(t.name, b.name) > 0.25
                            THEN (similarity(t.name, b.name) * 20)::int
                            ELSE 0 END
                   ) AS score
              FROM torrents t
              JOIN cand c ON c.id = t.id
             CROSS JOIN base b
        )
        SELECT id, name, small_descr, category_id, size, seeders,
               leechers, promotion, poster, times_completed,
               group_id, subtitle_group
          FROM scored
         WHERE score > 0
         ORDER BY score DESC, seeders DESC, id DESC
         LIMIT $5
        "#,
    );
    let rows = sqlx::query_as::<_, RelatedRow>(&sql)
        .bind(id)
        .bind(TAG_CAND)
        .bind(TRGM_CAND)
        .bind(CAT_CAND)
        .bind(limit)
        .fetch_all(db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(rows)
}
