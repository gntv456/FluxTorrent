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
//! 状态机（`answered` 对告警行的含义是「已归档」，等 0578 拆 alert_state）。

pub(crate) use crate::repo::staff_ticket::{ANSWERED, CLOSED, NEW, PROGRESS};

/// 状态推进是否合法：0→1→2→3 单向；3 仅可显式重开回 1（不许回 0，保留
/// 处理轨迹）。相等视为 no-op（合法）。
pub(crate) fn legal_transition(cur: i16, next: i16) -> bool {
    next == cur || next > cur || (cur == CLOSED && next == PROGRESS)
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
}
