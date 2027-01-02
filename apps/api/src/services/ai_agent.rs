//! AI 代管的纯函数核心：解析模型提案 JSON + 生成执行计划（0590）。
//!
//! 不碰 SQL、不碰 actix：只做确定性规则校验。所有计划条目都带
//! `eligible` 与 `why`，前端据此勾选/置灰，执行端也**必须重新调用
//! 本函数**复核一遍（绝不信任前端回传或模型自报的 eligible）。

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ProposedAction {
    pub action: String,
    pub id: i64,
    #[serde(default)]
    pub reason: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub accept: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
pub struct PlanEntry {
    pub proposed: ProposedAction,
    pub eligible: bool,
    pub why: String,
}

/// 模型回复的宽松解析：优先抓 ```json 代码块，否则找包含 "actions" 的
/// 最外层 {...}。解析失败时返回空动作表 + 截断后的原文摘要（纯文本分析）。
pub fn parse_agent_reply(text: &str) -> (String, Vec<ProposedAction>) {
    let trimmed = text.trim();
    let mut candidate: Option<&str> = None;
    if let Some(start) = trimmed.find("```") {
        let after_fence = &trimmed[start + 3..];
        let body = after_fence.strip_prefix("json").unwrap_or(after_fence);
        if let Some(end) = body.find("```") {
            candidate = Some(body[..end].trim());
        }
    }
    if candidate.is_none() {
        if let Some(b) = trimmed.find('{') {
            if let Some(e) = trimmed.rfind('}') {
                if e > b {
                    candidate = Some(&trimmed[b..=e]);
                }
            }
        }
    }
    if let Some(raw) = candidate {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(raw) {
            let summary = v
                .get("summary")
                .and_then(|s| s.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("模型已给出动作提案")
                .chars()
                .take(500)
                .collect();
            let mut out: Vec<ProposedAction> = v
                .get("actions")
                .and_then(|a| a.as_array())
                .into_iter()
                .flatten()
                .filter_map(|item| {
                    serde_json::from_value::<ProposedAction>(item.clone()).ok()
                })
                .take(50)
                .map(|mut a| {
                    a.action = a.action.trim().to_string();
                    a.reason = a.reason.trim().chars().take(800).collect();
                    a.note = a.note.trim().chars().take(800).collect();
                    a
                })
                .collect();
            out.truncate(50);
            return (summary, out);
        }
    }
    (trimmed.chars().take(500).collect(), Vec::new())
}

fn action_allowed(task: &str, action: &str) -> bool {
    match task {
        "review" => matches!(action, "approve_torrent" | "reject_torrent"),
        "trumps" => action == "resolve_trump",
        "tickets" => matches!(action, "reply_ticket" | "close_ticket"),
        "cheat" => {
            matches!(action, "claim_case" | "release_case" | "note_case")
        }
        _ => false,
    }
}

/// 把模型原始提案规整为执行计划（预览与确认执行共用这一把尺）。
/// allowed_ids 是本轮服务端喂给模型的候选主键集合（防幻觉 ID）。
pub fn plan_actions(
    task: &str,
    scope_on: bool,
    items: &[ProposedAction],
    allowed_ids: &HashSet<i64>,
    max_actions: usize,
) -> Vec<PlanEntry> {
    let mut seen: HashMap<(&str, i64), ()> = HashMap::new();
    let mut eligible_count = 0usize;
    let cap = max_actions.clamp(1, 20);
    let mut out = Vec::new();
    for item in items.iter().take(50) {
        let (ok, why) = if !scope_on {
            (false, "该管理范围未在站点设定 → AI 助手中开启授权")
        } else if !action_allowed(task, &item.action) {
            (false, "动作类型不属于本管理范围允许的白名单")
        } else if item.id <= 0 || !allowed_ids.contains(&item.id) {
            (false, "目标 ID 不在当前候选队列内（已拦截幻觉或过期目标）")
        } else if seen.insert((&item.action, item.id), ()).is_some() {
            (false, "同一目标同一动作的重复提案已去重")
        } else if needs_text(&item.action) && item.reason.is_empty() {
            (false, "该动作必须附带非空理由 / 答复正文")
        } else if item.action == "resolve_trump" && item.accept.is_none() {
            (false, "裁决动作必须明确 accept 为 true 或 false")
        } else if eligible_count >= cap {
            (false, "超出本轮单次最大动作数上限")
        } else {
            eligible_count += 1;
            (true, "符合授权范围与当前队列状态")
        };
        out.push(PlanEntry {
            proposed: item.clone(),
            eligible: ok,
            why: why.to_string(),
        });
    }
    out
}

fn needs_text(action: &str) -> bool {
    matches!(action, "reject_torrent" | "reply_ticket" | "note_case")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_fenced_and_prose_wrapped_json() {
        let raw =
            "分析如下：需要优先处理\n```json\n{\"summary\": \"处理两条\", \
                   \"actions\": [{\"action\": \"approve_torrent\", \"id\": 12, \
                   \"reason\": \"信息完整\"}]}\n```\n以上供参考";
        let (s, a) = parse_agent_reply(raw);
        assert_eq!(s, "处理两条");
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].id, 12);
        // 非 JSON 输出退化为纯文本摘要、零动作
        let (s2, a2) = parse_agent_reply("今天队列是空的，无需操作");
        assert_eq!(s2, "今天队列是空的，无需操作");
        assert!(a2.is_empty());
    }

    #[test]
    fn plan_blocks_unscoped_hallucinated_and_over_limit() {
        let ids: HashSet<i64> = [1, 2, 3, 4].into_iter().collect();
        let items = vec![
            ProposedAction {
                action: "approve_torrent".into(),
                id: 1,
                reason: String::new(),
                note: String::new(),
                accept: None,
            },
            ProposedAction {
                action: "ban_user".into(),
                id: 2,
                reason: "作弊".into(),
                note: String::new(),
                accept: None,
            },
            ProposedAction {
                action: "approve_torrent".into(),
                id: 999,
                reason: String::new(),
                note: String::new(),
                accept: None,
            },
            ProposedAction {
                action: "reject_torrent".into(),
                id: 2,
                reason: String::new(),
                note: String::new(),
                accept: None,
            },
            ProposedAction {
                action: "approve_torrent".into(),
                id: 3,
                reason: String::new(),
                note: String::new(),
                accept: None,
            },
        ];
        let p = plan_actions("review", true, &items, &ids, 2);
        assert!(p[0].eligible);
        assert!(!p[1].eligible); // ban_user 非白名单动作
        assert!(!p[2].eligible); // 999 幻觉 ID
        assert!(!p[3].eligible); // 拒绝无理由
        assert!(p[4].eligible); // 第 2 个合格项，max=2 时允许
        let p2 = plan_actions("review", true, &items, &ids, 1);
        assert!(p2[0].eligible);
        assert!(!p2[4].eligible);
        // 未授权 scope：全灭
        assert!(plan_actions("review", false, &items, &ids, 5)
            .iter()
            .all(|e| !e.eligible));
    }
}
