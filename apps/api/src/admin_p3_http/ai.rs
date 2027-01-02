//! 管理端 AI 助手（2027-01-01，路 B「管理端点直连」）：
//! `POST /admin/ai/run` —— 服务端定义的三类任务，prompt 模板在服务端
//! 拼装，站内数据不出后端；本端点只读，不改任何数据。
//!
//! 任务集（刻意收窄，防止把端点做成任意转发器）：
//!   * `draft`   群发文案起草：管理员给要点 → 主题 + 正文草稿；
//!   * `torrent` 审种辅助：种子 ID → 分类/简介完整度/技术信息可疑点提示；
//!   * `cheat`   作弊巡检解读：近 10 条 cheat 案件 → 共性风险点摘要；
//!   * `trumps`  举报裁决辅助：pending 裁决队列 → 类型分布 + 处理顺序。
//!
//! 边界：staff() 门卫（STAFF_PANEL）；LLM 接入配置走「设置中心非空优先，
//! env 兜底」（llm::Config::assemble，未配置返回明确文案）；任务白名单走
//! `check_enum`；取数走 repo（H 层禁 SQL）；结果只是辅助意见，面板文案
//! 明确「最终判断由管理员做出」。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::AuthUser;
use crate::llm;
use crate::repo::admin_ai::{CheatCaseRow, PendingTrumpRow, TorrentBriefRow};
use crate::state::AppState;

use super::meta::staff;

/// prompt 里单段素材的最大字符数（超长截断，防 nfo/长文打爆 token 预算）
const CLIP: usize = 6000;
/// 缺省生成上限；body 可带 max_tokens 覆盖，clamp 100..2000
const DEFAULT_MAX_TOKENS: u32 = 1200;
/// 任务白名单（与 check_enum 同源校验）
const TASKS: &[&str] = &["draft", "torrent", "cheat", "trumps"];
/// 巡检解读 / 裁决队列各自读取的条数
const CHEAT_CASES: i64 = 10;
const TRUMP_CASES: i64 = 10;

#[derive(Deserialize)]
pub struct AiRunBody {
    /// draft=群发文案 / torrent=审种辅助 / cheat=作弊巡检解读
    pub task: String,
    /// torrent 任务的种子 ID
    pub id: Option<i64>,
    /// draft 任务的写作要点
    pub input: Option<String>,
    /// 生成上限（可省；100..2000 clamp）
    pub max_tokens: Option<u32>,
}

/// 字符安全截断：按 char 数取前 max 个，超出加省略标记。
fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let head: String = s.chars().take(max).collect();
    format!("{head}…（已截断）")
}

fn build_draft_prompt(brief: &str) -> String {
    format!(
        "你是 PT 站的管理助理。请根据下面的要点起草一条站内信群发文案：\
第一行是主题（不超过 20 字），空一行后是正文（不超过 300 字）。\
语气友好、信息完整、不夸大；不要输出 Markdown 标记，不要编造要点\
之外的细节。写作要点：\n{}",
        clip(brief, CLIP)
    )
}

fn build_torrent_prompt(t: &TorrentBriefRow) -> String {
    format!(
        "你是 PT 站的审种助理。下面是一个待审核种子的信息，请从\
「分类正确性 / 简介完整度 / 技术信息可疑点」三方面给出审核提示：\
每方面不超过三句，用短句列点；信息不足的方面直接说「信息不足」。\
这仅是辅助意见，最终判断由审核员做出；不要编造信息中不存在的细节。\n\
分类：{}\n标题：{}\n小简介：{}\n简介：{}\n技术信息：{}\n体积：{} 字节\n",
        t.category.as_deref().unwrap_or("未知"),
        t.name,
        t.small_descr.as_deref().unwrap_or("（空）"),
        clip(t.descr.as_deref().unwrap_or("（空）"), CLIP),
        clip(t.media_info.as_deref().unwrap_or("（空）"), CLIP),
        t.size,
    )
}

fn build_cheat_prompt(rows: &[CheatCaseRow]) -> String {
    let mut list = String::new();
    for r in rows {
        list.push_str(&format!(
            "- 案件#{} 目标用户#{} 状态{} 优先级{} 风险分{} 理由：{}\n",
            r.id,
            r.ref_id,
            r.status,
            r.priority,
            r.risk_score
                .map(|v| v.to_string())
                .unwrap_or_else(|| "—".into()),
            clip(&r.reason, 300),
        ));
    }
    if list.is_empty() {
        list.push_str("（近 30 天没有 cheat 案件）\n");
    }
    format!(
        "你是 PT 站的反作弊助理。下面是最近的作弊案件清单，请：\
① 用不超过三句概括共性风险点；② 给出建议的核查顺序（哪些先查、为什么）；\
③ 提醒哪些证据还缺。仅是辅助意见，最终处理由管理员决定；\
不要编造清单之外的细节。案件清单：\n{list}"
    )
}

fn build_trumps_prompt(rows: &[PendingTrumpRow]) -> String {
    let mut list = String::new();
    for r in rows {
        list.push_str(&format!(
            "- 裁决#{} 种子：{} 举报类型：{} 备注：{}\n",
            r.id,
            r.torrent.as_deref().unwrap_or("（种子已删除）"),
            r.reason,
            if r.note.is_empty() {
                "（无）"
            } else {
                &r.note
            },
        ));
    }
    if list.is_empty() {
        list.push_str("（当前没有待裁决举报）\n");
    }
    format!(
        "你是 PT 站的裁决助理。下面是待处理的用户举报（trumping）队列，请：\
① 概括举报类型的分布（劣质/死种/错内容/重复等）；\
② 给出建议的处理顺序（哪些影响大、先处理）；\
③ 指出哪些举报备注信息不足、裁决前需要补证据。仅是辅助意见，\
最终裁决由版主做出；不要编造清单之外的细节。队列清单：\n{list}"
    )
}

#[post("/admin/ai/run")]
pub async fn admin_ai_run(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<AiRunBody>,
) -> DomainResult<HttpResponse> {
    let auth: AuthUser = staff(&req, &state).await?;
    super::check_enum("task", Some(&body.task), TASKS)?;
    let stored = crate::repo::admin_ai::llm_settings(&state.repo.db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    let Some(cfg) = llm::Config::assemble(stored) else {
        return Err(llm::config_missing());
    };
    let max_tokens = body
        .max_tokens
        .unwrap_or(DEFAULT_MAX_TOKENS)
        .clamp(100, 2000);
    let prompt = match body.task.as_str() {
        "draft" => {
            let brief = body.input.as_deref().unwrap_or("").trim();
            if brief.is_empty() {
                return Err(DomainError::Validation("请先填写写作要点".into()));
            }
            build_draft_prompt(brief)
        }
        "torrent" => {
            let id = body.id.ok_or_else(|| {
                DomainError::Validation("请填写种子 ID".into())
            })?;
            let row = crate::repo::admin_ai::torrent_brief(&state.repo.db, id)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?
                .ok_or(DomainError::NotFound(id))?;
            build_torrent_prompt(&row)
        }
        // check_enum 已保证 task ∈ 白名单；cheat/trumps 无入参
        "cheat" => {
            let rows = crate::repo::admin_ai::recent_cheat_cases(
                &state.repo.db,
                CHEAT_CASES,
            )
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
            build_cheat_prompt(&rows)
        }
        _ => {
            let rows = crate::repo::admin_ai::pending_trumps(
                &state.repo.db,
                TRUMP_CASES,
            )
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
            build_trumps_prompt(&rows)
        }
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
    fn draft_prompt_carries_brief_and_rules() {
        let p = build_draft_prompt("周六双倍上传活动");
        assert!(p.contains("周六双倍上传活动"));
        assert!(p.contains("站内信群发文案"));
        assert!(p.contains("不要编造"));
    }

    #[test]
    fn torrent_prompt_lists_three_aspects() {
        let t = TorrentBriefRow {
            name: "Example 2026".into(),
            category: Some("纪录片".into()),
            small_descr: None,
            descr: Some("简介内容".into()),
            media_info: Some("x264".into()),
            size: 123,
        };
        let p = build_torrent_prompt(&t);
        assert!(p.contains("Example 2026"));
        assert!(p.contains("纪录片"));
        assert!(p.contains("分类正确性"));
        assert!(p.contains("最终判断由审核员做出"));
    }

    #[test]
    fn cheat_prompt_handles_empty_and_rows() {
        let empty = build_cheat_prompt(&[]);
        assert!(empty.contains("近 30 天没有 cheat 案件"));
        let rows = vec![CheatCaseRow {
            id: 7,
            ref_id: 42,
            reason: "多账号".into(),
            priority: 2,
            risk_score: Some(88),
            status: 0,
        }];
        let p = build_cheat_prompt(&rows);
        assert!(p.contains("案件#7"));
        assert!(p.contains("风险分88"));
        assert!(p.contains("核查顺序"));
    }

    #[test]
    fn trumps_prompt_types_and_empty() {
        let empty = build_trumps_prompt(&[]);
        assert!(empty.contains("当前没有待裁决举报"));
        let rows = vec![PendingTrumpRow {
            id: 3,
            reason: "duplicate".into(),
            note: String::new(),
            torrent: Some("Show S01".into()),
        }];
        let p = build_trumps_prompt(&rows);
        assert!(p.contains("裁决#3"));
        assert!(p.contains("Show S01"));
        assert!(p.contains("举报类型"));
        assert!(p.contains("最终裁决由版主做出"));
    }

    #[test]
    fn clip_truncates_by_chars() {
        assert_eq!(clip("abcdef", 3), "abc…（已截断）");
        assert_eq!(clip("短文", 10), "短文");
    }
}
