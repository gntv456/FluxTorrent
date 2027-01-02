//! AI 助手的 prompt 模板集中地（A 10 个只读任务 + B 4 个代管任务）。
//! 模板写死在服务端：客户端只能传任务枚举、种子 ID 或写作要点，不能注入
//! 任意 system prompt；模型在代管任务里也只看到候选摘要与输出契约。

use crate::repo::admin_ai::{CheatCaseRow, PendingTrumpRow, TorrentBriefRow};
use crate::repo::admin_ai_insights::{
    CheatCand, OpsOverview, ReviewCand, TrumpCand,
};

pub const CLIP: usize = 6000;

pub fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let head: String = s.chars().take(max).collect();
    format!("{head}…（已截断）")
}

// ============ A 原有四个只读任务 ============

pub fn draft(brief: &str) -> String {
    format!(
        "你是 PT 站的管理助理。请根据下面的要点起草一条站内信群发文案：\
第一行是主题（不超过 20 字），空一行后是正文（不超过 300 字）。\
语气友好、信息完整、不夸大；不要输出 Markdown 标记，不要编造要点\
之外的细节。写作要点：\n{}",
        clip(brief, CLIP)
    )
}

pub fn torrent(t: &TorrentBriefRow) -> String {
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

pub fn cheat(rows: &[CheatCaseRow]) -> String {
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

pub fn trumps(rows: &[PendingTrumpRow]) -> String {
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

// ============ A 新增六个只读任务（0590） ============

fn gib(bytes: i64) -> String {
    format!("{:.2} GiB", bytes as f64 / 1_073_741_824.0)
}

pub fn ops_daily(o: &OpsOverview) -> String {
    let mut days = String::new();
    for (d, u, t) in &o.daily {
        days.push_str(&format!("- {d}：新注册 {u} 人、新发种 {t} 个\n"));
    }
    let rate = if o.approved_torrents + o.dead_torrents > 0 {
        o.approved_torrents as f64
            / (o.approved_torrents + o.dead_torrents) as f64
            * 100.0
    } else {
        0.0
    };
    format!(
        "你是 PT 站的运营分析师。请根据下面的站点运行数据写一份\
「运营日报解读」：① 近 7 天注册与发种趋势（哪天上/下滑，是否异常）；\
② 做种健康度与队列积压风险（死种占比、待审/工单/求种积压哪个最该先清）；\
③ 给站长三条本周运营动作建议（活动、补种方向、人力分配）。\
简洁分点，只根据给出的数据说话，不要编造数据里没有的数字。\n\
近 7 天每日数据：\n{days}\n\
当前快照：活种 {}（活种率 {rate:.1}%）、死种 {}；近 7 天活跃会员 {}；\
待审种子 {}、开放举报 {}、未结工单 {}、开放求种 {}；\
近 24h 上传 {} / 下载 {}",
        o.approved_torrents,
        o.dead_torrents,
        o.active_users_7d,
        o.pending_reviews,
        o.open_reports,
        o.open_tickets,
        o.open_requests,
        gib(o.uploaded_24h),
        gib(o.downloaded_24h),
    )
}

pub fn tickets_digest(rows: &[(i64, String, String, i16)]) -> String {
    let mut list = String::new();
    for (id, subj, body, st) in rows {
        list.push_str(&format!(
            "- 工单#{id}（状态{st}）主题：{} | 正文：{}\n",
            clip(subj, 100),
            clip(body, 260)
        ));
    }
    if list.is_empty() {
        list.push_str("（当前没有未结用户工单）\n");
    }
    format!(
        "你是 PT 站的客服主管助理。下面是当前未结的用户来信工单，请：\
① 按主题归类（邀请/下载/账号/举报申诉/其他）并指出共性卡点；\
② 挑出最紧急或积压最久的 3 单，说明为什么优先；\
③ 为其中信息清楚、可以直接答复的单草拟简短的回信建议（标明工单号）。\
不要编造工单里没有的事实。\n工单列表：\n{list}"
    )
}

pub fn requests_digest(rows: &[(i64, String, i64, i64, i32)]) -> String {
    let mut list = String::new();
    for (id, title, bounty, bids, age) in rows {
        list.push_str(&format!(
            "- 求种#{id}「{title}」悬赏 {bounty} 魔力 · {bids} 人加注 · \
             已挂 {age} 天\n"
        ));
    }
    if list.is_empty() {
        list.push_str("（当前没有开放求种）\n");
    }
    format!(
        "你是 PT 站的内容运营助理。下面是当前开放中的会员求种列表，请：\
① 归纳求种热点（哪些类型/年份/题材需求集中）；\
② 给出补种优先级排序（结合悬赏、加注人数、挂了多久，说明理由）；\
③ 给出一条「求种响应活动」的建议玩法（如何激励发布者补这批种）。\
仅依据清单信息分析。\n求种列表：\n{list}"
    )
}

pub fn logs_digest(rows: &[(String, String, String, i64, String)]) -> String {
    let mut list = String::new();
    for (level, src, sample, n, last) in rows {
        list.push_str(&format!(
            "- [{level}] 来源 {src} 出现 {n} 次（最后 {last} UTC）：{sample}\n"
        ));
    }
    if list.is_empty() {
        list.push_str("（近 24 小时没有 ERROR / WARN 日志）\n");
    }
    format!(
        "你是 PT 站的技术运维助理。下面是近 24 小时聚类后的 WARN/ERROR \
日志摘要，请：① 按影响面判断哪些可能是真故障（DB 连接、Redis、追踪器、\
定时任务）哪些只是用户触发的普通拒绝；② 按排查优先级排序并说明原因；\
③ 指出最该立刻去看容器日志/指标的 2 个模块。仅依据给出的日志摘要判断。\n\
日志聚合：\n{list}"
    )
}

pub fn search_terms(rows: &[(String, i64)]) -> String {
    let mut list = String::new();
    for (term, hits) in rows {
        list.push_str(&format!("- 「{term}」被搜索 {hits} 次\n"));
    }
    if list.is_empty() {
        list.push_str("（暂无搜索统计）\n");
    }
    format!(
        "你是 PT 站的内容选品助理。下面是站内会员搜索热词排行，请：\
① 归纳当前会员最关注的内容方向与关键词偏好；\
② 指出可能「搜了但站内种子不足」的方向（用词集中度推断需求缺口）；\
③ 建议一轮置顶推荐或专题合集方向。只基于词表做合理推断，\
不确定的标为「待核对」。\n搜索热词：\n{list}"
    )
}

pub fn translate(input: &str) -> String {
    format!(
        "你是专业的 PT 社区多语翻译。请把下面这段中文站点文案翻译成\
三种语言，并严格按以下三个小标题分段输出（不要加其他解释、不要 \
Markdown 代码块）：\n【繁体中文】\n…\n【English】\n…\n【日本語】\n…\n\
要求：术语符合 PT 圈习惯（魔力=Bonus/Bonus points/ボーナス、\
上传=Upload/アップロード 等按语境自然表达），保留原文的数字与链接。\n\
原文：\n{}",
        clip(input, 4000)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translate_prompt_has_three_sections() {
        let p = translate("周六双倍活动");
        assert!(p.contains("【English】") && p.contains("周六双倍活动"));
    }
}
