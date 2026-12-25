//! 风险档位的通知滞回状态机（0581）。
//!
//! 展示档位 `band` 仍在原阈值（watch=40）切换，供观察名单/自动开案使用；
//! 通知记忆单独存 `notified_band`：进入 watch 要等到 `watch+4` 才通知，
//! 离开 watch 要等到 `watch-4` 才通知；在死区内保持旧 notified_band。
//! 不能把展示 band 自己当上一次状态——那会在第一 Tick 越线后就丢掉记忆。

fn in_watch(band: &str) -> bool {
    matches!(band, "watch" | "high" | "critical")
}

/// 输入旧的通知档位、当前展示档位/分数、watch 阈值，返回：
/// `(新的 notified_band, 是否应发档位通知)`。
///
/// - 进入 watch 且 current=watch：score >= wt+4 才通知，否则保留旧闩。
/// - 离开 watch：score <= wt-4 才通知，否则保留旧闩（仍是 watch 侧）。
/// - 在 watch 内升 critical 仍立刻通知；critical 降到 high/watch 静默并
///   更新闩，保证之后再升 critical 还能通知。
pub(super) fn next_notified_band(
    prev: &str,
    band: &str,
    score: i32,
    wt: f64,
) -> (String, bool) {
    let was_watch = in_watch(prev);
    let now_watch = in_watch(band);
    let entering = !was_watch && now_watch;
    let leaving = was_watch && !now_watch;
    let in_deadband =
        (entering && band == "watch" && (score as f64) < wt + 4.0)
            || (leaving && (score as f64) > wt - 4.0);
    if in_deadband {
        return (prev.to_string(), false);
    }
    let escalated = band == "critical" && prev != "critical";
    let notify = entering || leaving || escalated;
    (band.to_string(), notify)
}

#[cfg(test)]
mod tests {
    use super::next_notified_band as step;

    const WT: f64 = 40.0;

    #[test]
    fn entering_watch_waits_for_plus_four_and_remembers_hysteresis() {
        let (latch, sent) = step("none", "watch", 41, WT);
        assert_eq!(latch, "none");
        assert!(!sent, "41 进入死区不应通知");
        let (latch, sent) = step(&latch, "watch", 44, WT);
        assert_eq!(latch, "watch");
        assert!(sent, "44 越过阈值应通知");
        let (latch, sent) = step(&latch, "watch", 45, WT);
        assert_eq!(latch, "watch");
        assert!(!sent, "同一档不重复通知");
        let (latch, sent) = step("low", "watch", 42, WT);
        assert_eq!(latch, "low");
        assert!(!sent);
        let (latch, sent) = step(&latch, "watch", 43, WT);
        assert_eq!(latch, "low");
        assert!(!sent, "保持旧闩，不会因每次重算而丢掉入场资格");
    }

    #[test]
    fn leaving_watch_waits_for_minus_four() {
        let (latch, sent) = step("watch", "low", 39, WT);
        assert_eq!(latch, "watch");
        assert!(!sent, "39 离开死区应静默且记住仍在 watch 侧");
        let (latch, sent) = step(&latch, "low", 38, WT);
        assert_eq!(latch, "watch");
        assert!(!sent);
        let (latch, sent) = step(&latch, "low", 36, WT);
        assert_eq!(latch, "low");
        assert!(sent, "36 越过滞回阈值应通知");
        let (latch, sent) = step(&latch, "low", 35, WT);
        assert_eq!(latch, "low");
        assert!(!sent, "同一档不重复通知");
    }

    #[test]
    fn watch_critical_and_none_paths_keep_escalation() {
        let (latch, sent) = step("none", "critical", 82, WT);
        assert_eq!(latch, "critical");
        assert!(sent, "直跳 critical 仍要通知");
        let (latch, sent) = step("high", "critical", 81, WT);
        assert_eq!(latch, "critical");
        assert!(sent, "watch 内升级 critical 仍要通知");
        let (latch, sent) = step("critical", "high", 65, WT);
        assert_eq!(latch, "high");
        assert!(!sent, "降到 high 不通知，但闩要跟回 high");
        let (_, sent) = step(&latch, "critical", 82, WT);
        assert!(sent, "critical -> high -> critical 应再次升级通知");
        let (latch, sent) = step("critical", "watch", 50, WT);
        assert_eq!(latch, "watch");
        assert!(!sent);
        let (latch, sent) = step("watch", "none", 10, WT);
        assert_eq!(latch, "none");
        assert!(sent, "从 watch 侧直接掉到 none 也应通知");
        let (latch, sent) = step("none", "low", 30, WT);
        assert_eq!(latch, "low");
        assert!(!sent, "none/low 互转静默");
        let (_, sent) = step(&latch, "watch", 45, WT);
        assert!(sent, "low -> watch 且已过 44 要通知");
    }

    #[test]
    fn deadband_holds_leave_critical_until_cleared() {
        let (latch, sent) = step("critical", "low", 39, WT);
        assert_eq!(latch, "critical");
        assert!(!sent);
        let (latch, sent) = step(&latch, "low", 36, WT);
        assert_eq!(latch, "low");
        assert!(sent, "critical 的离场也必须真的越过 -4 才通知");
        let (latch, sent) = step("none", "high", 61, WT);
        assert_eq!(latch, "high");
        assert!(sent, "绕过高档也属于进入 watch 侧");
    }
}
