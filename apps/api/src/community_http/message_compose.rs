//! 站内私信的主题 / 正文装饰规则（2026-12-24 审查下沉）。
//!
//! 原先 message_send 在拼 Re/Fw 前缀与引用原文**之前**校验 120/5000：
//! 117~120 字的主题加 `Re: ` 后落库超限还能发；引用原文、逐轮 Re(n) 更可
//! 无限叠加；`Re(2): x` 会被拼成 `Re(2): Re(2): x`。规则与上限只有这一份，
//! 写口在校验/落库前调它们，前端 maxLength 与此同数（120 / 5000）。

pub(crate) const SUBJECT_MAX: usize = 120;
pub(crate) const BODY_MAX: usize = 5000;
const QUOTE_SEP: &str = "\n\n———— 原信 ————\n";

fn fit_prefixed(prefix: &str, base: &str, max: usize) -> String {
    let budget = max.saturating_sub(prefix.chars().count());
    let mut out = String::from(prefix);
    out.extend(base.trim().chars().take(budget));
    out
}

/// 回复主题：`Re:` 不重复；`Re(n):` 递增；最终主题不超 [`SUBJECT_MAX`] 字。
pub(crate) fn next_reply_subject(orig: &str) -> String {
    let s = orig.trim();
    if let Some(rest) = s.strip_prefix("Re(") {
        if let Some(end) = rest.find("):") {
            if let Ok(n) = rest[..end].trim().parse::<u32>() {
                let tail = rest[end + 2..].trim_start();
                let pfx = format!("Re({}): ", n.saturating_add(1));
                return fit_prefixed(&pfx, tail, SUBJECT_MAX);
            }
        }
    }
    let tail = s.strip_prefix("Re:").map(str::trim_start).unwrap_or(s);
    fit_prefixed("Re: ", tail, SUBJECT_MAX)
}

/// 转发主题：`Fw: ` 前缀 + 原主题正文，不超 [`SUBJECT_MAX`] 字。
pub(crate) fn forward_subject(orig: &str) -> String {
    fit_prefixed("Fw: ", orig, SUBJECT_MAX)
}

/// 回复正文：用户正文 + 引用原信；引用最多填到 [`BODY_MAX`] 字，超长截断。
/// 用户正文本身由调用方先判 ≤ BODY_MAX（不替用户悄悄截断自己写的字）。
pub(crate) fn reply_text(input: &str, orig: &str) -> String {
    if orig.is_empty() {
        return input.to_string();
    }
    let used = input.chars().count() + QUOTE_SEP.chars().count();
    if used >= BODY_MAX {
        return input.to_string();
    }
    let quoted: String = orig.chars().take(BODY_MAX - used).collect();
    format!("{input}{QUOTE_SEP}{quoted}")
}

/// 转发正文：原信正文；历史遗留超长时截到 [`BODY_MAX`] 字。
pub(crate) fn forward_text(orig: &str) -> String {
    orig.chars().take(BODY_MAX).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reply_subject_numbering_and_cap() {
        assert_eq!(next_reply_subject("你好"), "Re: 你好");
        assert_eq!(next_reply_subject("Re: 你好"), "Re: 你好");
        assert_eq!(next_reply_subject("Re(2): 你好"), "Re(3): 你好");
        let long = "主".repeat(120);
        let got = next_reply_subject(&long);
        assert_eq!(got.chars().count(), SUBJECT_MAX);
        assert!(got.starts_with("Re: "));
        assert_eq!(next_reply_subject("Re(2): 你好"), "Re(3): 你好");
    }

    #[test]
    fn reply_text_keeps_total_within_body_limit() {
        let short = reply_text("回复", "原信");
        assert_eq!(short, "回复\n\n———— 原信 ————\n原信");
        let input = "新".repeat(4990);
        let orig = "旧".repeat(4000);
        let got = reply_text(&input, &orig);
        assert!(got.chars().count() <= BODY_MAX, "{}", got.chars().count());
        assert!(got.starts_with(&input));
        // 放不下引用时不再追加分隔符，长度也不能变大。
        let full = reply_text(&"新".repeat(BODY_MAX), &orig);
        assert_eq!(full.chars().count(), BODY_MAX);
        // 转发旧超长正文同样收口。
        assert_eq!(forward_text(&orig).chars().count(), 4000);
        assert_eq!(forward_text(&"旧".repeat(6000)).chars().count(), BODY_MAX);
    }
}
