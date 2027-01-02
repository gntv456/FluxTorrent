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

/// 后台「AI 助手」分区存储的 LLM 接入配置（site_settings，0587）。
/// 空串 = 未在后台填写（H 层按「DB 非空优先，env 兜底」组装）。
pub struct StoredLlmSettings {
    pub base_url: String,
    pub api_key: String,
    pub route: String,
}

/// 读取后台 LLM 接入三键。每次 AI 调用读一次（调用频度低，不设缓存，
/// 设置中心改完即时生效）。
pub async fn llm_settings(db: &PgPool) -> sqlx::Result<StoredLlmSettings> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, value FROM site_settings \
         WHERE name IN ('llm_base_url','llm_api_key','llm_route')",
    )
    .fetch_all(db)
    .await?;
    let get = |key: &str| {
        rows.iter()
            .find(|(n, _)| n == key)
            .map(|(_, v)| v.trim().to_string())
            .unwrap_or_default()
    };
    Ok(StoredLlmSettings {
        base_url: get("llm_base_url"),
        api_key: get("llm_api_key"),
        route: get("llm_route"),
    })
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
    Ok(
        row.map(|(name, category, small_descr, descr, media_info, size)| {
            TorrentBriefRow {
                name,
                category,
                small_descr,
                descr,
                media_info,
                size,
            }
        }),
    )
}

/// 最近 N 条 cheat 案件（新 → 旧）。
pub async fn recent_cheat_cases(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<CheatCaseRow>> {
    let rows: Vec<(i64, i64, String, i16, Option<i32>, i16)> = sqlx::query_as(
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

/// 站长对 AI 代管的授权策略（0590，settings_meta min_class=98）。
#[derive(Clone, Debug, PartialEq)]
pub struct AgentPolicy {
    pub enabled: bool,
    pub auto: bool,
    pub max_actions: usize,
    pub scope_review: bool,
    pub scope_trumps: bool,
    pub scope_tickets: bool,
    pub scope_cheat: bool,
}

impl AgentPolicy {
    pub fn scope_on(&self, task: &str) -> bool {
        match task {
            "review" => self.scope_review,
            "trumps" => self.scope_trumps,
            "tickets" => self.scope_tickets,
            "cheat" => self.scope_cheat,
            _ => false,
        }
    }
}

/// 读取站长授权策略（与 LLM 三键同口径：每次调用读库，改完即时生效）。
pub async fn agent_policy(db: &PgPool) -> sqlx::Result<AgentPolicy> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT name, value FROM site_settings WHERE name IN (\
         'ai_agent_enabled','ai_exec_mode','ai_max_actions',\
         'ai_scope_review','ai_scope_trumps','ai_scope_tickets',\
         'ai_scope_cheat')",
    )
    .fetch_all(db)
    .await?;
    let get = |key: &str| {
        rows.iter()
            .find(|(n, _)| n == key)
            .map(|(_, v)| v.trim().to_string())
            .unwrap_or_default()
    };
    Ok(AgentPolicy {
        enabled: get("ai_agent_enabled") == "yes",
        auto: get("ai_exec_mode") == "auto",
        max_actions: get("ai_max_actions")
            .parse::<usize>()
            .unwrap_or(5)
            .clamp(1, 20),
        scope_review: get("ai_scope_review") == "yes",
        scope_trumps: get("ai_scope_trumps") == "yes",
        scope_tickets: get("ai_scope_tickets") == "yes",
        scope_cheat: get("ai_scope_cheat") == "yes",
    })
}
