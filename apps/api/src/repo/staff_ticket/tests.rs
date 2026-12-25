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
