//! 岗位数值防线测试（2026-12-07 薪资实测缺口②③拆件）。
//!
//! 背景：此前岗位底薪零校验——有 exam.manage 者可建 9999 亿底薪岗位，
//! 登记后成员自领即凭空铸出一万亿魔力（本地实测复现）；负薪岗位建得出来
//! 但登记口上界算成负数，无人能登记（死岗）。

use super::jixiao_types::{
    jixiao_validate_numbers, JixiaoTypeReq, JIXIAO_BASE_PAY_MAX,
};
use crate::errors::DomainError;

fn req(base_pay: i64, bonus: serde_json::Value) -> JixiaoTypeReq {
    JixiaoTypeReq {
        name: "测试岗".into(),
        metrics: None,
        base_pay: Some(base_pay),
        min_requirements: None,
        bonus_rules: Some(bonus),
        description: None,
    }
}

fn ok(base_pay: i64) -> bool {
    jixiao_validate_numbers(&req(base_pay, serde_json::json!({}))).is_ok()
}

#[test]
fn base_pay_within_bounds_accepted() {
    assert!(ok(0));
    assert!(ok(5000));
    assert!(ok(JIXIAO_BASE_PAY_MAX));
}

#[test]
fn base_pay_out_of_bounds_rejected() {
    // 负薪：死岗（登记口上界算成负数）
    assert!(!ok(-1));
    assert!(!ok(-100));
    // 超上限：铸币口
    assert!(!ok(JIXIAO_BASE_PAY_MAX + 1));
    assert!(!ok(999_999_999_999));
}

#[test]
fn bonus_rule_bounds_enforced() {
    let v = |step: i64, pct: i64| {
        let rules = serde_json::json!({
            "months_per_step": step,
            "percent_per_step": pct,
        });
        jixiao_validate_numbers(&req(1000, rules)).is_ok()
    };
    assert!(v(3, 10)); // 现网默认
    assert!(v(1, 100)); // 边界内
    assert!(!v(0, 10)); // 周期 0 → 除零
    assert!(!v(-1, 10));
    assert!(!v(3, 101)); // 加成 >100%：每档翻倍以上
    assert!(!v(3, -1));
}

#[test]
fn bonus_rule_absent_passes() {
    // 旧数据 bonus_rules={} / 缺键：不拦（回落全站配置）
    assert!(jixiao_validate_numbers(&req(1000, serde_json::json!({}))).is_ok());
    assert!(jixiao_validate_numbers(&req(
        1000,
        serde_json::json!({"percent_per_step": 10})
    ))
    .is_ok());
}

#[test]
fn error_message_is_validation() {
    match jixiao_validate_numbers(&req(-5, serde_json::json!({}))) {
        Err(DomainError::Validation(m)) => assert!(m.contains("岗位底薪")),
        other => panic!("期望 Validation，实得 {other:?}"),
    }
}
