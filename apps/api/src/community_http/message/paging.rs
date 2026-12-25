//! 信箱列表的 has_more 判据（独立成件，message.rs 已贴 300 行门）。

/// `offset` 是已经跳过的行数（不是页码）。
/// 本页之后还有记录 ⇔ `offset + 本页行数 < total`。
pub(super) fn has_more(total: i64, offset: i64, returned: usize) -> bool {
    offset.saturating_add(returned as i64) < total
}

#[cfg(test)]
mod tests {
    use super::has_more;

    #[test]
    fn has_more_accounts_for_offset_on_full_last_page() {
        assert!(has_more(200, 0, 100), "first of two full pages");
        assert!(
            !has_more(200, 100, 100),
            "offset 100 already used the total"
        );
        assert!(!has_more(150, 100, 50), "short final page");
        assert!(has_more(201, 100, 100), "one more remains");
        assert!(!has_more(100, 100, 0), "offset past end");
    }

    #[test]
    fn has_more_saturates_at_i64_max() {
        assert!(!has_more(i64::MAX, i64::MAX, 1));
        assert!(!has_more(0, i64::MAX, 1));
    }

    #[test]
    fn inbox_rows_and_total_both_filter_self_addressed_private_mail() {
        let src = include_str!("../message.rs");
        let predicate = concat!(
            "AND (m.sender_id IS DISTINCT FROM m.receiver_id",
            " OR m.kind IS NOT NULL)"
        );
        assert_eq!(src.matches(predicate).count(), 2, "SELECT 与 COUNT 同过滤");
        assert!(
            src.contains("$7 = (m.sender_id IS NULL OR m.kind IS NOT NULL)")
        );
        assert!(
            src.contains("$5 = (m.sender_id IS NULL OR m.kind IS NOT NULL)")
        );
    }

    #[test]
    fn conversation_detail_offset_reaches_sql_after_newest_first_order() {
        let repo = include_str!("../../repo/staff_pm.rs");
        assert!(repo.contains(") u ORDER BY id DESC LIMIT $3 OFFSET $4"));
        assert!(repo.contains(".bind(offset.max(0))"));
        assert!(repo.contains("pm_with(db, me, other, limit, offset, true)"));
        let thread = include_str!("../message_thread.rs");
        assert!(thread.contains("let offset = q.offset.unwrap_or(0).max(0);"));
    }
}
