//! staffmessages 工单状态**规则**（IA v2.2，2026-12-22）。
//!
//! SQL 住 `repo::staff_ticket`（FRAME §2：H 层禁 SQL），本件零 sqlx——
//! 只放状态机规则，三个 handler（staff_answer / ticket / staffbox）的
//! 写口直接调 repo，状态校验调这里的 legal_transition。
//!
//! 为什么单拎规则：`answered`（0/1）与 `ticket_status`（四态）是同一件事
//! 的两个投影，此前四处各写各的 CASE——审计 P1 抓过「只写 answered 不动
//! ticket_status，已答复的单永远停在『新』被置顶」。现在规则只在一处。
//!
//! 边界：只管 **用户来信**（`permission IS NULL`）；系统告警行不进工单
//! 状态机——告警状态住独立列 `alert_state`（0582：0 待处理 / 1 已归档），
//! `answered` / `ticket_status` 从此只属于用户来信。

pub(crate) use crate::repo::staff_ticket::{ANSWERED, CLOSED, NEW, PROGRESS};

/// 状态推进是否合法：0→1→2→3 单向；3 仅可显式重开回 1（不许回 0，保留
/// 处理轨迹）。相等视为 no-op（合法）。
pub(crate) fn legal_transition(cur: i16, next: i16) -> bool {
    next == cur || next > cur || (cur == CLOSED && next == PROGRESS)
}

/// **用户追问**能否把工单从 `cur` 拉回「处理中」（0578）。
///
/// 与 `legal_transition` 是两套规则、各管一边：那套是 staff 侧的推进
/// 规则（2 → 1 在那边**仍然被拒**，`transition_table` 钉着）；这套只给
///来信人自己的追问接口用。用户追问 = 「你答的没解决」，所以只认
/// 「已答复待确认」这一态回退；新单(0)还没人接（追问=重复提交，应去
/// 新建）、已关闭(3) 不再流转（应新建）。
pub(crate) fn note_can_reopen(cur: i16) -> bool {
    cur == ANSWERED
}

/// 追问接口接受哪些状态下的追加（含不触发回退的「处理中」）。
pub(crate) fn note_allowed_states(cur: i16) -> bool {
    cur == PROGRESS || cur == ANSWERED
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 状态机是产品契约（0078），逐条钉死：正向推进放行、回退拒绝、
    /// 关闭单只许重开到处理中。
    #[test]
    fn transition_table() {
        for (a, b) in [(0, 0), (0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)] {
            assert!(legal_transition(a, b), "{a}->{b} 应放行");
        }
        assert!(legal_transition(3, 1), "关闭单重开到处理中应放行");
        for (a, b) in [(1, 0), (2, 0), (2, 1), (3, 0), (3, 2)] {
            assert!(!legal_transition(a, b), "{a}->{b} 应拒绝");
        }
    }

    /// answered 的派生规则（文档口径）与 repo SQL 里的 CASE 同义。
    #[test]
    fn answered_derivation_matches_sql_case() {
        let derived = |s: i16| if s >= 2 { 1 } else { 0 };
        assert_eq!(derived(NEW), 0);
        assert_eq!(derived(PROGRESS), 0);
        assert_eq!(derived(ANSWERED), 1);
        assert_eq!(derived(CLOSED), 1);
    }

    /// 0578 追问：用户侧回退只认「已答复待确认」一态；且**不**松动 staff
    /// 侧规则——2→1 在 legal_transition 里依旧被拒（上面 transition_table
    /// 已钉，这里再钉一次两者的边界，防止日后有人把两套规则合并）。
    #[test]
    fn note_reopen_only_from_answered_and_staff_rules_untouched() {
        assert!(note_can_reopen(ANSWERED), "待确认态追问应回退到处理中");
        for s in [NEW, PROGRESS, CLOSED] {
            assert!(!note_can_reopen(s), "{s} 不应被追问回退");
        }
        assert!(
            !legal_transition(ANSWERED, PROGRESS),
            "staff 侧 2→1 必须仍被拒"
        );
        assert!(!legal_transition(PROGRESS, NEW), "staff 侧 1→0 必须仍被拒");
        // 用户侧回退边 2→1 **不**出现在 staff 规则里：两张表各自完整
        assert_eq!(
            (0..=3).filter(|&s| note_can_reopen(s)).collect::<Vec<_>>(),
            vec![ANSWERED],
            "用户侧回退只认待确认一态"
        );
    }

    /// 追问接口接受的态 = 处理中 + 待确认；新单与已关闭不在内。
    #[test]
    fn note_allowed_only_in_progress_or_answered() {
        assert!(note_allowed_states(PROGRESS));
        assert!(note_allowed_states(ANSWERED));
        assert!(!note_allowed_states(NEW));
        assert!(!note_allowed_states(CLOSED));
    }
}
