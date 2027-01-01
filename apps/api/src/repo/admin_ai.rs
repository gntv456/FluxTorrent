//! 管理端 AI 助手取数（H 层禁 SQL：查询集中住在 repo，2027-01-01）。
//! 供 admin_p3_http/ai.rs 的三类任务消费：
//!   * torrent_row  审种辅助：单条种子摘要（含分类名，LEFT JOIN 容错）
//!   * recent_cheat 作弊巡检解读：最近 N 条 cheat 案件（reports.ref_type='cheat'）

use sqlx::PgPool;

/// 待审种子摘要行。media_info 为 JSONB 文本（0020 起，站内口径）；
/// category 可空（LEFT JOIN）。
pub struct TorrentBriefRow {
    pub name: String,
    pub category: Option<String>,
    pub small_descr: Option<String>,
    pub descr: Option<String>,
    pub media_info: Option<String>,
    pub size: i64,
}

/// 一条 cheat 案件行。案件长在 reports（ref_type='cheat'，0367）。
pub struct CheatCaseRow {
    pub id: i64,
    pub ref_id: i64,
    pub reason: String,
    pub priority: i16,
    pub risk_score: Option<i32>,
    pub status: i16,
}

/// 一条待裁决举报行（trumping 队列，0336；status='pending'）。
pub struct PendingTrumpRow {
    pub id: i64,
    /// bad_quality / dead / wrong_content / duplicate / other
    pub reason: String,
    pub note: String,
    /// 被举报种子名；LEFT JOIN 容错（种子可能已被删除）
    pub torrent: Option<String>,
}

/// 单条种子摘要；不存在返回 None（H 层映射 NotFound）。
pub async fn torrent_brief(
    db: &PgPool,
    id: i64,
) -> sqlx::Result<Option<TorrentBriefRow>> {
    let row: Option<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        i64,
    )> = sqlx::query_as(
        "SELECT t.name, c.name, t.small_descr, t.descr, \
         t.media_info::text, t.size \
         FROM torrents t LEFT JOIN categories c ON c.id = t.category_id \
         WHERE t.id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;
    Ok(row.map(
        |(name, category, small_descr, descr, media_info, size)| {
            TorrentBriefRow {
                name,
                category,
                small_descr,
                descr,
                media_info,
                size,
            }
        },
    ))
}

/// 最近 N 条 cheat 案件（新 → 旧）。
pub async fn recent_cheat_cases(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<CheatCaseRow>> {
    let rows: Vec<(i64, i64, String, i16, Option<i32>, i16)> =
        sqlx::query_as(
            "SELECT id, ref_id, reason, priority, risk_score, status \
             FROM reports WHERE ref_type = 'cheat' \
             ORDER BY created_at DESC LIMIT $1",
        )
        .bind(limit)
        .fetch_all(db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(id, ref_id, reason, priority, risk_score, status)| {
            CheatCaseRow {
                id,
                ref_id,
                reason,
                priority,
                risk_score,
                status,
            }
        })
        .collect())
}

/// 待裁决举报队列（status='pending'，新 → 旧）。
pub async fn pending_trumps(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<PendingTrumpRow>> {
    let rows: Vec<(i64, String, String, Option<String>)> = sqlx::query_as(
        "SELECT t.id, t.reason, t.note, tor.name \
         FROM torrent_trumps t \
         LEFT JOIN torrents tor ON tor.id = t.torrent_id \
         WHERE t.status = 'pending' ORDER BY t.id DESC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, reason, note, torrent)| PendingTrumpRow {
            id,
            reason,
            note,
            torrent,
        })
        .collect())
}
