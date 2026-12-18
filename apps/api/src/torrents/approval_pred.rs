//! 审核状态谓词（列表 / 计数两侧同源）。
//! 2026-12-18 从 torrents/list_noclamp_as.rs 拆出：纯字符串构造，不碰 SQL 执行。
//! 拆出原因：rustfmt 要求该文件的 `sec_sql` 一行折成两行，而 line_limit 基线
//! 不许变长——按仓库纪律「超限文件拆件、不抬基线」，把这段自洽的谓词构造归位。

use super::types::TorrentFilter;

/// 审核状态相关的四段谓词文本。列表侧参数槽位是 `$10`，计数侧是 `$7`，
/// 两处 bind 序号不同，分别生成（口径完全一致）。
pub(super) struct ApprovalPreds {
    /// 列表内层：` AND (… OR $10::bool)`
    pub list_inner: String,
    /// 列表外层闸门：`(… OR $10::bool)`
    pub list_gate: String,
    /// 计数内层：` AND (… OR $7::bool)`
    pub count_inner: String,
    /// 计数外层闸门：`(… OR $7::bool)`
    pub count_gate: String,
}

/// 由 `filter.approval / show_pending / show_rejected` 生成四段谓词。
///
/// 审核状态（0102 + 0170 站点开关）：默认视图 = 已通过；开关放行待审/被拒
/// （列表带徽标）。集合由白名单枚举拼接常量文本，无注入面。
/// 3 = 回收站独立视图：`POST /torrents/{id}/restore` 的读端，没有它
/// 软删种只能靠 approval=2 混在被拒种里被看见，恢复口等于没入口。
/// 被拒视图含软删 3 维持原口径；外层闸门与计数侧同口径。
///
/// 内层谓词与外层闸门必须同口径放行：include_unapproved（staff see_banned）
/// 为真时待审/被拒/软删都要出现在结果里，内层若仍是纯 AND IN，会把闸门
/// 刚放行的行又滤掉——`?include_unapproved=1` 静默退化成「只看过审」
/// （2026-10-25 版主三轮深测实测：库内 0/2/3 态 86 行一行不出）。
/// 外层闸门：include_unapproved 放行全部之外，开关放行的默认集合也须放行
/// —— 否则开关开了仍被 (status=1 OR ...) 滤掉。
pub(super) fn approval_preds(filter: &TorrentFilter) -> ApprovalPreds {
    let allowed: Vec<i16> = match filter.approval {
        Some(3) => vec![3],
        Some(2) => vec![2, 3],
        Some(1) => vec![1],
        _ => {
            let mut set = vec![1];
            if filter.show_pending {
                set.insert(0, 0);
            }
            if filter.show_rejected {
                set.push(2);
            }
            set
        }
    };
    let in_list = allowed
        .iter()
        .map(|v| v.to_string())
        .collect::<Vec<_>>()
        .join(", ");
    ApprovalPreds {
        list_inner: format!(
            " AND (t.approval_status IN ({in_list}) OR $10::bool)"
        ),
        list_gate: format!("(t.approval_status IN ({in_list}) OR $10::bool)"),
        count_inner: format!(
            " AND (t.approval_status IN ({in_list}) OR $7::bool)"
        ),
        count_gate: format!("(t.approval_status IN ({in_list}) OR $7::bool)"),
    }
}

#[cfg(test)]
mod tests {
    use super::approval_preds;
    use crate::torrents::types::TorrentFilter;

    fn f(
        approval: Option<i16>,
        pending: bool,
        rejected: bool,
    ) -> TorrentFilter {
        let mut t = TorrentFilter::default();
        t.approval = approval;
        t.show_pending = pending;
        t.show_rejected = rejected;
        t
    }

    #[test]
    fn default_view_is_approved_only() {
        let p = approval_preds(&f(None, false, false));
        assert_eq!(p.list_gate, "(t.approval_status IN (1) OR $10::bool)");
        assert_eq!(p.count_gate, "(t.approval_status IN (1) OR $7::bool)");
    }

    #[test]
    fn switches_widen_the_default_set() {
        let p = approval_preds(&f(None, true, true));
        assert!(p.list_gate.contains("IN (0, 1, 2)"), "{}", p.list_gate);
    }

    #[test]
    fn recycle_bin_is_soft_deleted_only() {
        let p = approval_preds(&f(Some(3), false, false));
        assert!(p.list_gate.contains("IN (3)"), "{}", p.list_gate);
    }

    #[test]
    fn inner_has_leading_and_outer_does_not() {
        let p = approval_preds(&f(Some(2), false, false));
        assert!(p.list_inner.starts_with(" AND ("));
        assert!(p.list_inner.contains("IN (2, 3)"));
        assert!(p.list_gate.starts_with("(t.approval_status"));
    }
}
