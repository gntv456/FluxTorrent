//! 管理端 AI 助手（A 类只读辅助任务，10 项；2027-01-02 扩充自 4 项）。
//! `POST /admin/ai/run` —— 服务端定义任务白名单，prompt 在服务端拼装，
//! 端点只读不改任何业务数据；B 类代管（写动作）走 `ai_agent.rs` 独立端点。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::AuthUser;
use crate::llm;
use crate::repo::admin_ai::{self, CheatCaseRow, PendingTrumpRow};
use crate::state::AppState;

use super::meta::staff;
use crate::services::ai_prompts as prompts;

/// 单次输入写作要点的最大长度
const INPUT_MAX: usize = 2000;
/// 缺省生成上限；body 可带 max_tokens 覆盖，clamp 100..2000
const DEFAULT_MAX_TOKENS: u32 = 1200;
const QUEUE_LIMIT: i64 = 10;
const REQUESTS_LIMIT: i64 = 25;
const TERMS_LIMIT: i64 = 40;

/// 任务白名单（10 项）
pub(crate) const TASKS: &[&str] = &[
    "draft",           // 文案起草
    "translate",       // 多语翻译草稿
    "torrent",         // 审种辅助（单条）
    "cheat",           // 反作弊巡检解读
    "trumps",          // 举报裁决辅助
    "ops_daily",       // 运营日报解读
    "tickets_digest",  // 工单积压摘要
    "requests_digest", // 求种缺口分析
    "logs_digest",     // 系统异常日志摘要
    "search_terms",    // 搜索热词选品
];

#[derive(Deserialize)]
pub struct RunReq {
    pub task: String,
    #[serde(default)]
    pub id: Option<i64>,
    #[serde(default)]
    pub input: Option<String>,
    #[serde(default)]
    pub max_tokens: Option<u32>,
}

#[post("/admin/ai/run")]
pub async fn admin_ai_run(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<RunReq>,
) -> DomainResult<HttpResponse> {
    let auth: AuthUser = staff(&req, &state).await?;
    super::check_enum("task", Some(&body.task), TASKS)?;
    let stored = admin_ai::llm_settings(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let Some(cfg) = llm::Config::assemble(stored) else {
        return Err(llm::config_missing());
    };
    let max_tokens = body
        .max_tokens
        .unwrap_or(DEFAULT_MAX_TOKENS)
        .clamp(100, 2000);
    let db = &state.repo.db;
    let prompt = match body.task.as_str() {
        "draft" | "translate" => {
            let brief = body.input.as_deref().unwrap_or("").trim();
            if brief.is_empty() {
                return Err(DomainError::Validation("请先填写写作要点".into()));
            }
            if brief.chars().count() > INPUT_MAX {
                return Err(DomainError::Validation("要点过长".into()));
            }
            if body.task == "draft" {
                prompts::draft(brief)
            } else {
                prompts::translate(brief)
            }
        }
        "torrent" => {
            let id = body.id.ok_or_else(|| {
                DomainError::Validation("请填写种子 ID".into())
            })?;
            let row = admin_ai::torrent_brief(db, id)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?
                .ok_or(DomainError::NotFound(id))?;
            prompts::torrent(&row)
        }
        "cheat" => {
            let rows: Vec<CheatCaseRow> =
                admin_ai::recent_cheat_cases(db, QUEUE_LIMIT)
                    .await
                    .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::cheat(&rows)
        }
        "trumps" => {
            let rows: Vec<PendingTrumpRow> =
                admin_ai::pending_trumps(db, QUEUE_LIMIT)
                    .await
                    .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::trumps(&rows)
        }
        "ops_daily" => {
            let o = crate::repo::admin_ai_insights::ops_overview(db)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::ops_daily(&o)
        }
        "tickets_digest" => {
            let rows = crate::repo::admin_ai_insights::open_ticket_rows(
                db,
                QUEUE_LIMIT + 5,
            )
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::tickets_digest(&rows)
        }
        "requests_digest" => {
            let rows = crate::repo::admin_ai_insights::open_request_rows(
                db,
                REQUESTS_LIMIT,
            )
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::requests_digest(&rows)
        }
        "logs_digest" => {
            let rows = crate::repo::admin_ai_insights::error_log_groups(db, 20)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::logs_digest(&rows)
        }
        "search_terms" => {
            let rows = crate::repo::admin_ai_insights::top_search_terms(
                db,
                TERMS_LIMIT,
            )
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
            prompts::search_terms(&rows)
        }
        _ => unreachable!("task already checked against TASKS"),
    };
    let started = std::time::Instant::now();
    let text = llm::chat(&cfg, &prompt, max_tokens).await?;
    tracing::info!(
        uid = auth.id,
        task = %body.task,
        ms = started.elapsed().as_millis() as u64,
        "admin ai run"
    );
    Ok(ok(serde_json::json!({
        "task": body.task,
        "route": cfg.route,
        "ms": started.elapsed().as_millis() as u64,
        "text": text,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_whitelist_has_ten_unique_tasks() {
        assert_eq!(TASKS.len(), 10);
        for (i, t) in TASKS.iter().enumerate() {
            assert!(!TASKS[..i].contains(t), "duplicate task {t}");
        }
    }

    #[test]
    fn new_prompt_builders_mention_key_material() {
        let p = prompts::translate("周六双倍活动开始");
        assert!(p.contains("【English】") && p.contains("周六双倍活动开始"));
        let ops = crate::repo::admin_ai_insights::OpsOverview {
            daily: vec![("01-02".into(), 3, 5)],
            approved_torrents: 90,
            dead_torrents: 10,
            active_users_7d: 50,
            pending_reviews: 4,
            open_reports: 2,
            open_tickets: 1,
            open_requests: 6,
            uploaded_24h: 1_073_741_824,
            downloaded_24h: 0,
        };
        let s = prompts::ops_daily(&ops);
        assert!(s.contains("01-02") && s.contains("活种率 90.0%"));
    }
}
