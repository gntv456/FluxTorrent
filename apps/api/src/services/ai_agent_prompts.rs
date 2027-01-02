//! B 类 AI 代管任务的 prompt 模板与输出契约（0590）。
//! 明确候选 ID 白名单、可用动作枚举与「宁缺毋滥」纪律。

use crate::repo::admin_ai_insights::{CheatCand, ReviewCand, TrumpCand};

use crate::services::ai_prompts::clip;

fn agent_contract(task_rule: &str, max_actions: usize) -> String {
    format!(
        "\n{task_rule}\n\
严格输出契约（只输出两段，不要寒暄）：\n\
第一行写：摘要：<100 字以内中文总体判断>\n\
随后输出唯一一个 ```json 代码块，格式为：\n\
```json\n\
{{\"summary\":\"一句中文总结\",\"actions\":[\
{{\"action\":\"动作名\",\"id\":123,\"reason\":\"理由或正文\",\
\"note\":\"说明\",\"accept\":true}}]}}\n\
```\n\
硬性约束：\n\
- id 必须且只能来自上面候选列表里出现过的 ID（禁止编造或猜测 ID）；\n\
- 只用该任务允许的 action 字段（用不到的字段可省略）；\n\
- 最多给 {max_actions} 条动作；拿不准、证据不足、需要看原图/NFO 的\
一律不放进 actions（宁缺毋滥，留给人判断）；\n\
- 若当前候选都不适合处理，输出空数组 actions: []。"
    )
}

pub fn review(rows: &[ReviewCand], max: usize) -> String {
    let mut list = String::new();
    for (id, name, cat, sd, descr, size) in rows {
        list.push_str(&format!(
            "- 种子ID={id} 分类={} 体积={:.2}GB 标题={} 小简介={} 简介摘录={}\n",
            cat.as_deref().unwrap_or("未分类"),
            *size as f64 / 1_073_741_824.0,
            clip(name, 120),
            clip(sd.as_deref().unwrap_or(""), 120),
            clip(descr.as_deref().unwrap_or(""), 350),
        ));
    }
    if list.is_empty() {
        list.push_str("（当前待审队列为空）\n");
    }
    format!(
        "你是 PT 站的审种管理员助理，协助处理待审种子队列。\n\
允许的动作：\n\
- approve_torrent：{{\"action\":\"approve_torrent\",\"id\":种子ID}}（通过）\n\
- reject_torrent：{{\"action\":\"reject_torrent\",\"id\":种子ID,\
\"reason\":\"明确拒因\"}}（拒绝，reason 必填）\n\
判断尺度：分类合理、标题规范、简介信息完整可读的才建议 approve；\
简介空白/一句话敷衍、标题乱码或明显货不对板才建议 reject 并写清理由。\
审核员本人发布的种子系统会自动拦截自审。\n当前待审候选：\n{list}\n{}",
        agent_contract("", max)
    )
}

pub fn trumps(rows: &[TrumpCand], max: usize) -> String {
    let mut list = String::new();
    for (id, tid, name, reason, note) in rows {
        list.push_str(&format!(
            "- 举报单ID={id} 被举报种子ID={tid} 名称={} 类型={reason} 备注={}\n",
            clip(name.as_deref().unwrap_or("（种子已删）"), 100),
            clip(note, 250),
        ));
    }
    if list.is_empty() {
        list.push_str("（当前没有待裁决举报）\n");
    }
    format!(
        "你是 PT 站的举报裁决助理。请处理待裁决举报队列。\n\
允许的动作：\n\
- resolve_trump：{{\"action\":\"resolve_trump\",\"id\":举报单ID,\
\"accept\":true或false,\"note\":\"裁决说明\"}}\n\
注意：accept=true 会采纳举报并把被举报种子下架（淘汰）；\
accept=false 为驳回举报。只有死种（dead）、明确重复（duplicate）、\
错内容证据具体的才考虑 accept=true；备注空泛、主观评价或证据不足的\
建议 accept=false 驳回或干脆不动作留人工。\n当前候选：\n{list}\n{}",
        agent_contract("", max)
    )
}

pub fn tickets(rows: &[(i64, String, String, i16)], max: usize) -> String {
    let mut list = String::new();
    for (id, subj, body, st) in rows {
        let st_txt = match st {
            0 => "新工单",
            1 => "处理中",
            _ => "已答复未关闭",
        };
        list.push_str(&format!(
            "- 工单ID={id}（{st_txt}）主题={} 正文={}\n",
            clip(subj, 100),
            clip(body, 350),
        ));
    }
    if list.is_empty() {
        list.push_str("（当前没有未关闭工单）\n");
    }
    format!(
        "你是 PT 站的客服工单管理员助理。请处理用户来信工单。\n\
允许的动作：\n\
- reply_ticket：{{\"action\":\"reply_ticket\",\"id\":工单ID,\
\"reason\":\"给用户的回信正文\"}}（会对用户发站内私信并置已答复；\
只针对状态为「新工单/处理中」的单，正文要礼貌、直接解答问题、150字内）\n\
- close_ticket：{{\"action\":\"close_ticket\",\"id\":工单ID}}\
（仅对状态为「已答复未关闭」且无新追问的单）\n\
需要用户提供截图/账号信息才能解决的不要泛泛回信，留给人或写清需要补充什么。\n\
当前工单候选：\n{list}\n{}",
        agent_contract("", max)
    )
}

pub fn cheat(rows: &[CheatCand], max: usize) -> String {
    let mut list = String::new();
    for (id, uid, reason, status, prio, risk) in rows {
        list.push_str(&format!(
            "- 案件ID={id} 用户ID={uid} 状态={status} 优先级={prio} \
             风险分={} 理由={}\n",
            risk.map(|v| v.to_string()).unwrap_or_else(|| "—".into()),
            clip(reason, 200),
        ));
    }
    if list.is_empty() {
        list.push_str("（当前没有未结反作弊案件）\n");
    }
    format!(
        "你是 PT 站的反作弊值班助理，负责案件协同整理（你没有封禁权）。\n\
允许的动作：\n\
- claim_case：{{\"action\":\"claim_case\",\"id\":案件ID}}（认领案件到名下）\n\
- release_case：{{\"action\":\"release_case\",\"id\":案件ID}}\
（释放自己名下已认领的案件，仅限确实暂无法处理的）\n\
- note_case：{{\"action\":\"note_case\",\"id\":案件ID,\
\"reason\":\"核查备注\"}}（写入协同备注：已知风险点、建议核查的证据项、\
建议的处理优先级；200字内，只写材料里有的或合理推断的）\n\
纪律：你只整理案件、认领并留核查备注，绝不提议任何封禁/扣流量动作；\
优先给高优先级、高风险分的案件写具体可执行的核查备注。\n当前候选：\n{list}\n{}",
        agent_contract("", max)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_prompts_embed_contract_and_candidates() {
        let rows = vec![(
            7,
            "Test Movie 2026".into(),
            Some("电影".into()),
            None,
            None,
            2_000_000_000,
        )];
        let p = review(&rows, 5);
        assert!(p.contains("种子ID=7"));
        assert!(p.contains("approve_torrent"));
        assert!(p.contains("最多给 5 条动作"));
        let c = cheat(&[], 3);
        assert!(c.contains("没有未结反作弊案件"));
        assert!(c.contains("claim_case"));
    }
}
