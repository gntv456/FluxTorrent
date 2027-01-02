//! 管理端 AI 代管端点（B 类：站长授权范围内执行写动作，0590）。
//!
//! 三枚端点（全部 staff 门卫 + 对应域权限）：
//!   * POST /admin/ai/agent         {task, execute} —— 分析候选并出提案；
//!     仅当 `execute=true` 且站长已开「总开关 + auto 档 + 该范围」时才在
//!     当轮直接执行，否则一律只返回预览计划（零写业务库）。
//!   * POST /admin/ai/agent/execute {task, actions} —— 确认执行口：
//!     不调 LLM，对回传的提案重新跑 `plan_actions`（范围 + 最新候选白名单 +
//!     条数上限），只执行通过的条目。
//!   * GET  /admin/ai/agent/history —— 最近运行记录 + 当前站长授权策略，
//!     供面板展示范围状态与回看 AI 干了什么。

use std::sync::Arc;
use std::time::Instant;

use actix_web::{get, post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::authz::{self, perm};
use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::llm;
use crate::repo::admin_ai;
use crate::repo::admin_ai_actions as acts;
use crate::services::ai_agent::{self, ProposedAction};
use crate::state::AppState;

use super::meta::staff;
use crate::services::ai_agent_run as exec;

pub(crate) const AGENT_TASKS: &[&str] =
    &["review", "trumps", "tickets", "cheat"];

#[derive(Deserialize)]
pub struct AgentRunReq {
    pub task: String,
    #[serde(default)]
    pub execute: bool,
}

#[derive(Deserialize)]
pub struct AgentExecReq {
    pub task: String,
    #[serde(default)]
    pub actions: Vec<ProposedAction>,
}

#[post("/admin/ai/agent")]
pub async fn admin_ai_agent_run(
    req: HttpRequest,
    state: web::Data<Arc<AppState>>,
    body: web::Json<AgentRunReq>,
) -> DomainResult<HttpResponse> {
    let auth = staff(&req, &state).await?;
    super::check_enum("task", Some(&body.task), AGENT_TASKS)?;
    require_domain_perm(&state, &auth, &body.task).await?;
    let db = &state.repo.db;
    let policy = admin_ai::agent_policy(db)
        .await
        .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    let scope_on = policy.scope_on(&body.task);
    // auto 当轮直接执行的前置条件：execute=true + 总开关开 + auto 档 + 范围开
    let do_auto = body.execute && policy.enabled && policy.auto && scope_on;

    let stored = admin_ai::llm_settings(db)
        .await
        .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    let Some(cfg) = llm::Config::assemble(stored) else {
        return Err(llm::config_missing());
    };
    let (allowed_ids, prompt) =
        exec::candidates_and_prompt(state.get_ref(), &body.task, &policy)
            .await
            .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    let started = Instant::now();
    let text = llm::chat(&cfg, &prompt, 1500).await?;
    let ms = started.elapsed().as_millis() as u64;
    let (summary, raw) = ai_agent::parse_agent_reply(&text);
    let plan = ai_agent::plan_actions(
        &body.task,
        scope_on,
        &raw,
        &allowed_ids,
        policy.max_actions,
    );
    if do_auto {
        let route = cfg.route.clone();
        let (results, run_id) = exec::execute_plan(
            state.get_ref(),
            auth.id,
            &body.task,
            &plan,
            &policy,
            "auto",
            &summary,
            &route,
            ms,
        )
        .await
        .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
        return Ok(ok(serde_json::json!({
            "task": body.task, "mode": "auto", "summary": summary,
            "route": route, "plan": plan, "results": results,
            "run_id": run_id,
        })));
    }
    Ok(ok(serde_json::json!({
        "task": body.task, "mode": "preview", "summary": summary,
        "route": cfg.route, "plan": plan, "results": [],
        "run_id": serde_json::Value::Null,
    })))
}

#[post("/admin/ai/agent/execute")]
pub async fn admin_ai_agent_execute(
    req: HttpRequest,
    state: web::Data<Arc<AppState>>,
    body: web::Json<AgentExecReq>,
) -> DomainResult<HttpResponse> {
    let auth = staff(&req, &state).await?;
    super::check_enum("task", Some(&body.task), AGENT_TASKS)?;
    require_domain_perm(&state, &auth, &body.task).await?;
    if body.actions.is_empty() {
        return Err(DomainError::Validation("没有选中的执行提案".into()));
    }
    if body.actions.len() > 50 {
        return Err(DomainError::Validation("单次提交提案过多".into()));
    }
    let db = &state.repo.db;
    let policy = admin_ai::agent_policy(db)
        .await
        .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    if !policy.enabled {
        return Err(DomainError::Validation(
            "AI 代管总开关未开启：请到 站点设定 → AI 助手 开启总开关".into(),
        ));
    }
    // 重新拉最新候选队列与白名单复核（防过期提案 / 篡改）
    let (allowed_ids, _) =
        exec::candidates_and_prompt(state.get_ref(), &body.task, &policy)
            .await
            .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    let plan = ai_agent::plan_actions(
        &body.task,
        policy.scope_on(&body.task),
        &body.actions,
        &allowed_ids,
        policy.max_actions,
    );
    let started = Instant::now();
    let summary =
        format!("管理员确认执行（提交 {} 条提案）", body.actions.len());
    let route = if policy.auto {
        "auto-policy"
    } else {
        "confirm-policy"
    };
    let (results, run_id) = exec::execute_plan(
        state.get_ref(),
        auth.id,
        &body.task,
        &plan,
        &policy,
        "confirm",
        &summary,
        route,
        started.elapsed().as_millis() as u64,
    )
    .await
    .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    Ok(ok(serde_json::json!({
        "task": body.task, "mode": "confirm", "summary": summary,
        "results": results, "run_id": run_id,
    })))
}

#[get("/admin/ai/agent/history")]
pub async fn admin_ai_agent_history(
    req: HttpRequest,
    state: web::Data<Arc<AppState>>,
) -> DomainResult<HttpResponse> {
    let auth = staff(&req, &state).await?;
    authz::require_perm(&state, &auth, perm::SETTINGS_MANAGE).await?;
    let db = &state.repo.db;
    let policy = admin_ai::agent_policy(db)
        .await
        .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    let runs = acts::list_runs(db, 15)
        .await
        .map_err(|e| DomainError::Internal(anyhow::anyhow!("{e}")))?;
    Ok(ok(serde_json::json!({
        "policy": {
            "enabled": policy.enabled,
            "auto": policy.auto,
            "max_actions": policy.max_actions,
            "scopes": {
                "review": policy.scope_review,
                "trumps": policy.scope_trumps,
                "tickets": policy.scope_tickets,
                "cheat": policy.scope_cheat,
            },
        },
        "runs": runs,
    })))
}

async fn require_domain_perm(
    state: &web::Data<Arc<AppState>>,
    auth: &crate::http::AuthUser,
    task: &str,
) -> DomainResult<()> {
    let key = match task {
        "review" => perm::TORRENT_REVIEW,
        "trumps" => perm::TORRENT_MANAGE,
        "tickets" => perm::STAFF_MESSAGE,
        "cheat" => perm::CHEAT_CASES_MODERATE,
        _ => return Err(DomainError::Validation("未知代管任务".into())),
    };
    authz::require_perm(state, auth, key).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_tasks_four_scopes() {
        assert_eq!(AGENT_TASKS.len(), 4);
        for t in AGENT_TASKS {
            assert!(matches!(*t, "review" | "trumps" | "tickets" | "cheat"));
        }
    }
}
