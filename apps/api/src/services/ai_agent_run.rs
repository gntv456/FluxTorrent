//! AI 代管计划执行器（0590）：只接受已过 plan_actions 复核的条目，
//! 逐条调用与后台原端点同口径的业务写口，落运行记录与审计。

use std::collections::HashSet;
use std::sync::Arc;

use crate::repo::admin_ai::AgentPolicy;
use crate::repo::admin_ai_actions as acts;
use crate::repo::admin_ai_insights as ins;
use crate::services::ai_agent::{PlanEntry, ProposedAction};
use crate::services::review_decide::{decide_one, DecideOutcome};
use crate::state::AppState;

use crate::services::ai_agent_prompts as prompts;

const CAND_LIMIT: i64 = 20;

/// 拉当前候选队列，返回 (白名单 id 集合, 拼好的模型 prompt)。
pub(crate) async fn candidates_and_prompt(
    state: &AppState,
    task: &str,
    policy: &AgentPolicy,
) -> sqlx::Result<(HashSet<i64>, String)> {
    let db = &state.repo.db;
    let max = policy.max_actions;
    Ok(match task {
        "review" => {
            let r = ins::review_candidates(db, CAND_LIMIT).await?;
            let ids = r.iter().map(|x| x.0).collect();
            (ids, prompts::review(&r, max))
        }
        "trumps" => {
            let r = ins::trump_candidates(db, CAND_LIMIT).await?;
            let ids = r.iter().map(|x| x.0).collect();
            (ids, prompts::trumps(&r, max))
        }
        "tickets" => {
            let r = ins::agent_ticket_candidates(db, CAND_LIMIT).await?;
            let ids = r.iter().map(|x| x.0).collect();
            (ids, prompts::tickets(&r, max))
        }
        _ => {
            let r = ins::cheat_candidates(db, CAND_LIMIT).await?;
            let ids = r.iter().map(|x| x.0).collect();
            (ids, prompts::cheat(&r, max))
        }
    })
}

pub(crate) async fn execute_plan(
    state: &Arc<AppState>,
    actor: i64,
    task: &str,
    plan: &[PlanEntry],
    policy: &AgentPolicy,
    mode: &str,
    summary: &str,
    route: &str,
    ms: u64,
) -> Result<(Vec<serde_json::Value>, i64), String> {
    let mut results = Vec::new();
    for entry in plan {
        if !entry.eligible {
            continue;
        }
        let (ok, msg) = execute_one(state, actor, task, &entry.proposed).await;
        results.push(serde_json::json!({
            "action": entry.proposed.action,
            "id": entry.proposed.id,
            "ok": ok,
            "msg": msg,
        }));
    }
    let ok_count = results.iter().filter(|r| r["ok"] == true).count();
    let run_id = acts::record_run(
        &state.repo.db,
        actor,
        task,
        mode,
        &format!("{summary}（执行 {} 条，成功 {ok_count} 条）", results.len()),
        &serde_json::Value::Array(results.clone()),
        route,
        ms,
    )
    .await
    .map_err(|e| e.to_string())?;
    state
        .repo
        .audit_detail(
            Some(actor),
            "ai.agent.run",
            None,
            Some("AI 代管执行"),
            Some(serde_json::json!({
                "task": task, "mode": mode, "run_id": run_id,
                "policy_auto": policy.auto, "ms": ms,
            })),
        )
        .await;
    Ok((results, run_id))
}

async fn execute_one(
    state: &Arc<AppState>,
    actor: i64,
    task: &str,
    p: &ProposedAction,
) -> (bool, String) {
    let db = &state.repo.db;
    let res: Result<String, String> = match (task, p.action.as_str()) {
        ("review", "approve_torrent") => {
            review_decide(state, actor, p.id, true, &p.reason).await
        }
        ("review", "reject_torrent") => {
            review_decide(state, actor, p.id, false, &p.reason).await
        }
        ("trumps", "resolve_trump") => {
            let note = if p.note.is_empty() {
                &p.reason
            } else {
                &p.note
            };
            match acts::resolve_trump(
                db,
                actor,
                p.id,
                p.accept.unwrap_or(false),
                note,
            )
            .await
            {
                Ok(Some("accepted")) => {
                    audit(state, actor, "trump.resolve", p.id).await;
                    Ok("已采纳举报并淘汰被举报种子".into())
                }
                Ok(Some(_)) => {
                    audit(state, actor, "trump.resolve", p.id).await;
                    Ok("已驳回该举报".into())
                }
                Ok(None) => Ok("该举报已被处理或不存在，跳过".into()),
                Err(e) => Err(format!("数据库错误：{e}")),
            }
        }
        ("tickets", "reply_ticket") => {
            match acts::reply_ticket(db, actor, p.id, &p.reason).await {
                Ok(true) => {
                    audit(state, actor, "ai.ticket.reply", p.id).await;
                    Ok("已发送回信并置为已答复".into())
                }
                Ok(false) => Ok("工单已答复或不存在，跳过".into()),
                Err(e) => Err(format!("数据库错误：{e}")),
            }
        }
        ("tickets", "close_ticket") => {
            match acts::close_answered_ticket(db, actor, p.id).await {
                Ok(msg) if msg == "已关闭" => {
                    audit(state, actor, "ai.ticket.close", p.id).await;
                    Ok(msg.to_string())
                }
                Ok(msg) => Ok(msg.to_string()),
                Err(e) => Err(format!("数据库错误：{e}")),
            }
        }
        ("cheat", "claim_case") => {
            match acts::set_case_claim(db, actor, p.id, false).await {
                Ok(n) if n > 0 => {
                    audit(state, actor, "ai.case.claim", p.id).await;
                    Ok("已认领该案件".into())
                }
                Ok(_) => Ok("案件已被认领或不可认领，跳过".into()),
                Err(e) => Err(format!("数据库错误：{e}")),
            }
        }
        ("cheat", "release_case") => {
            match acts::set_case_claim(db, actor, p.id, true).await {
                Ok(n) if n > 0 => {
                    audit(state, actor, "ai.case.release", p.id).await;
                    Ok("已释放本人认领的案件".into())
                }
                Ok(_) => Ok("非本人认领或已释放，跳过".into()),
                Err(e) => Err(format!("数据库错误：{e}")),
            }
        }
        ("cheat", "note_case") => {
            match acts::add_case_note(db, actor, p.id, &p.reason).await {
                Ok(Some(_)) => {
                    audit(state, actor, "ai.case.note", p.id).await;
                    Ok("已写入核查备注".into())
                }
                Ok(None) => Ok("案件不存在，跳过".into()),
                Err(e) => Err(format!("数据库错误：{e}")),
            }
        }
        _ => Err("不支持的动作类型".into()),
    };
    match res {
        Ok(m) => (true, m),
        Err(m) => (false, m),
    }
}

async fn review_decide(
    state: &Arc<AppState>,
    actor: i64,
    id: i64,
    approve: bool,
    reason: &str,
) -> Result<String, String> {
    match decide_one(state, actor, id, approve, reason, None, false, true).await
    {
        Ok(DecideOutcome::Done) => Ok(if approve {
            "已通过该种子（通知与留痕已完成）".into()
        } else {
            "已拒绝该种子（通知与留痕已完成）".into()
        }),
        Ok(DecideOutcome::NotFound) => Err("种子不存在，跳过".into()),
        Ok(DecideOutcome::SelfConflict) => {
            Err("操作者本人的种子，利益冲突拦截".into())
        }
        Ok(DecideOutcome::NotPending) => {
            Err("种子已不在待审状态（可能刚被人处理），跳过".into())
        }
        Err(e) => Err(format!("裁决失败：{e}")),
    }
}

async fn audit(state: &Arc<AppState>, actor: i64, action: &str, id: i64) {
    state
        .repo
        .audit_detail(
            Some(actor),
            action,
            Some(id),
            None,
            Some(serde_json::json!({"via": "ai_agent"})),
        )
        .await;
}
