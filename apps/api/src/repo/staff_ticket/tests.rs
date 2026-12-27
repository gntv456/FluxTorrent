//! 未答复追问不能阻止真实的 staff_answer，也不能被无答复的状态变更吞掉。
//!
//! 这里不连库，锁住两条写口里的 SQL 守卫：`advance(Some(..))` 才允许刷新
//! 答复元数据并越过待答复追问；`advance_many` 继续与同一待答复谓词同口径。
//! 行为回归见 `cargo test -p flux-api staff_ticket::tests`。

use super::*;

const SRC: &str = include_str!("../staff_ticket.rs");

fn production_source() -> &'static str {
    SRC.split("#[cfg(test)]").next().unwrap_or(SRC)
}

#[test]
fn pending_notes_predicate_matches_unanswered_semantics() {
    assert!(PENDING_NOTES_SQL.contains("n.staffmessage_id = staffmessages.id"));
    assert!(PENDING_NOTES_SQL.contains("staffmessages.last_answer_at IS NULL"));
    assert!(PENDING_NOTES_SQL
        .contains("n.created_at > staffmessages.last_answer_at"));
}

#[test]
fn advance_answer_metadata_requires_an_actual_answer() {
    let code = production_source();
    assert_eq!(
        code.matches("AND $4::text IS NOT NULL").count(),
        3,
        "answered_by / answered_at / last_answer_at 三列都要以真实 answer 为前提"
    );
    assert!(code.contains("AND ($4::text IS NOT NULL OR $2::smallint < 2"));
    assert!(code.contains("OR NOT {PENDING_NOTES_SQL}"));
}

#[test]
fn advance_many_and_answer_path_share_the_same_guard() {
    let code = production_source();
    let start = code
        .find("pub async fn advance_many(")
        .expect("advance_many 定义");
    assert!(code[start..].contains("AND NOT {PENDING_NOTES_SQL}"));
    let answer = include_str!("../../community_http/staff_answer.rs");
    assert!(answer.contains("Some(body.answer.trim())"));
    assert!(answer.contains("staff_ticket::advance("));
}

#[test]
fn ticket_update_path_never_passes_an_answer() {
    let ticket = include_str!("../../community_http/ticket.rs");
    assert!(ticket.contains("new_s, auth.id, None"));
}

/// 取一个 `pub async fn` 的源码片段（到下一个顶层函数 / 文件尾）。
fn fn_src<'a>(code: &'a str, name: &str) -> &'a str {
    let needle = format!("pub async fn {name}(");
    let start = code
        .find(&needle)
        .unwrap_or_else(|| panic!("缺少函数 {name}"));
    let rest = &code[start..];
    let end = rest[1..]
        .find("\npub async fn ")
        .map(|i| i + 1)
        .unwrap_or(rest.len());
    &rest[..end]
}

/// v2.1 修正④：工单写口只碰用户来信（permission IS NULL）；
/// 告警归档单独走 permission IS NOT NULL 且只归档 answered=0。
#[test]
fn every_ticket_write_port_guards_user_mail_only() {
    let code = production_source();
    for name in [
        "advance",
        "advance_many",
        "confirm_close",
        "reopen_on_note",
        "lock_status",
        "lock_answer_target",
        "set_fields",
    ] {
        let body = fn_src(code, name);
        // fn_src 到下一个 `pub async fn` 为止，会带上下一函数的文档注释；
        // 先去掉行注释再判权限守卫，避免把文档字面量当成 SQL。
        let body = body
            .lines()
            .filter(|l| !l.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n");
        assert!(
            body.contains("permission IS NULL"),
            "{name} 必须带 permission IS NULL 守卫"
        );
        assert!(
            !body.contains("permission IS NOT NULL"),
            "{name} 不得放行系统告警行"
        );
    }
    let archive = fn_src(code, "archive_alerts_many");
    assert!(archive.contains("permission IS NOT NULL"));
    assert!(archive.contains("SET alert_state = 1"));
    assert!(archive.contains("alert_state = 0"));
    assert!(
        !archive.contains("answered") && !archive.contains("ticket_status"),
        "告警归档不得改 answered / ticket_status（工单投影列只属于用户来信）"
    );
}

/// v2.1 修正② + 0582：alerts=1 缺省只查未答复（alert_state=0）；
/// `state` 为规范参数，`answered` 保留兼容别名；非法值回退 0。
#[test]
fn alerts_default_to_unanswered() {
    let src = include_str!("../../community_http/staffbox.rs");
    assert!(src.contains("let raw_alert_state: Option<&str>"));
    assert!(src.contains("None => Some(0)"));
    assert!(src.contains("Some(\"all\") => None"));
    assert!(src.contains("Some(\"1\") | Some(\"true\") => Some(1)"));
    assert!(src.contains("Some(_) => Some(0)"));
    assert!(src.contains(
        "let filter_state = if alerts { alert_state } else { answered_i };"
    ));
    assert!(src.contains("x-total-count"));
    let list = include_str!("../staff_ticket_list.rs");
    assert!(list.contains("WHERE alert_state = 0 AND permission IS NOT NULL"));
    assert!(list.contains("let state_col = if alerts {"));
    assert!(list.contains("\"s.alert_state\""));
    assert!(list.contains("\"s.answered\""));
    assert!(list.contains("AND ($1::int IS NULL OR {state_col} = $1)"));
}

/// v2.1 修正① / 拍板 2：badges 不产出 staff.ticket，alerts 不并入 staffbox。
#[test]
fn badges_have_no_duplicate_staff_ticket_key() {
    let badges = include_str!("../../auth_http/me_badges.rs");
    assert!(badges.contains("\"staffbox\": staffbox"));
    assert!(badges.contains("\"alerts\": alerts"));
    assert!(!badges.contains("\"ticket\":"));
    assert!(badges.contains("answered = 0 AND permission IS NULL"));
    assert!(badges.contains("pending_alerts(db)"));
}

/// v2.1 修正⑥ / 拍板 1：0577 只含 alert_category，同源靠 BEFORE 触发器。
#[test]
fn migration_0577_is_category_only_and_trigger_sourced() {
    let sql = include_str!(
        "../../../migrations/0577_staffmessages_alert_category.sql"
    );
    assert!(sql.contains("ADD COLUMN IF NOT EXISTS alert_category"));
    assert!(sql.contains("UPDATE staffmessages"));
    assert!(sql.contains(
        "SET alert_category = flux_alert_category(permission, subject)"
    ));
    assert!(sql.contains("CREATE INDEX idx_staffmessages_alert_category"));
    assert!(sql.contains(
        "BEFORE INSERT OR UPDATE OF permission, subject, alert_category"
    ));
    let trigger = concat!(
        "NEW.alert_category := flux_alert_category(",
        "NEW.permission, NEW.subject)"
    );
    assert!(sql.contains(trigger));
    assert!(sql.contains("ELSE 'other'"));
    assert!(!sql.contains("alert_state"), "alert_state 不得进 0577");
}

/// 0582：告警独立状态列 + 旧 answered 回填 + 新部分索引；不重写旧列。
#[test]
fn migration_0582_splits_alert_state() {
    let sql =
        include_str!("../../../migrations/0582_staffmessages_alert_state.sql");
    assert!(sql.contains(
        "ADD COLUMN IF NOT EXISTS alert_state smallint NOT NULL DEFAULT 0"
    ));
    assert!(sql.contains("CHECK (alert_state IN (0, 1))"));
    assert!(sql.contains("WHERE permission IS NOT NULL"));
    assert!(sql.contains("AND answered = 1"));
    assert!(sql
        .contains("CREATE INDEX IF NOT EXISTS idx_staffmessages_alert_state"));
    assert!(
        sql.contains("ON staffmessages (alert_state, alert_category, id DESC)")
    );
    assert!(!sql.contains("SET answered"), "回填不得改写 answered");
    assert!(!sql.contains("ticket_status ="), "不得重写旧 ticket_status");
}

/// 0583（稳定后）：退役旧告警索引、清零告警行遗留状态列，并用 CHECK 钉死
/// 用户来信 / 系统告警两域；不得动用户来信还要用的两列及其索引。
#[test]
fn migration_0583_retires_legacy_alert_state_columns() {
    let sql = include_str!(
        "../../../migrations/0583_staffmessages_alert_legacy_cleanup.sql"
    );
    assert!(
        sql.contains("DROP INDEX IF EXISTS idx_staffmessages_alert_category")
    );
    assert!(sql.contains("SET answered = 0,"));
    assert!(sql.contains("ticket_status = 0"));
    assert!(sql.contains("AND (answered <> 0 OR ticket_status <> 0)"));
    assert!(sql.contains("ADD CONSTRAINT staffmessages_state_split_check"));
    assert!(sql.contains("(permission IS NULL AND alert_state = 0)"));
    assert!(sql.contains(
        "(permission IS NOT NULL AND answered = 0 AND ticket_status = 0)"
    ));
    // 不删用户来信还要用的列/索引，也不误删 0582 的新索引
    assert!(!sql.contains("DROP COLUMN"));
    assert!(!sql.contains("DROP INDEX IF EXISTS idx_staffmessages_answered"));
    assert!(!sql.contains("DROP INDEX IF EXISTS idx_staffmsg_ticket"));
    assert!(!sql.contains(concat!(
        "DROP INDEX IF EXISTS ",
        "idx_staffmessages_alert_state"
    )));
}

/// v2.1 证据 3：分页排序键固定，且有唯一 tie-break。
#[test]
fn list_queries_pin_stable_order_keys() {
    let list = include_str!("../staff_ticket_list.rs");
    assert!(list
        .contains("ORDER BY s.ticket_status ASC, s.priority DESC, s.id DESC"));
    assert!(list.contains("ELSE COALESCE(q.note_at, s.created_at) END DESC"));
    assert!(list.contains("s.id DESC LIMIT $3 OFFSET $4"));
}
