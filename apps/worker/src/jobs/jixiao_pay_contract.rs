//! 定薪基数契约测试（2026-12-07 薪资实测缺口①）。
//!
//! 契约：worker 结算与 API 自领的实发基数 = 登记行 amount>0 ? amount : 岗位
//! base_pay。此前三条发薪路径全读岗位 base_pay，登记时定的薪只存库不参与
//! 计算（实测：底薪 5000 登记定薪 3000，自领实发 7500）。
//!
//! PendingClaim 字段多、构造要全量——这里用 helper 造最小行，只变 amount /
//! base_pay 两个维度。

use super::jixiao_loop::PendingClaim;

fn claim(base_pay: i64, amount: i64) -> PendingClaim {
    PendingClaim {
        id: 1,
        user_id: 1,
        type_id: 1,
        name: "测试岗".into(),
        base_pay,
        min_requirements: serde_json::Value::Null,
        bonus_rules: serde_json::Value::Null,
        amount,
        base_seed_seconds: 0,
        base_uploaded: 0,
        base_uploads: 0,
    }
}

#[test]
fn assigned_amount_overrides_base_pay() {
    // 登记定薪 3000，岗位底薪 5000 → 按定薪发
    assert_eq!(claim(5000, 3000).pay_base(), 3000);
    // 登记定薪高于岗位底薪（3 倍内合法）→ 仍按定薪
    assert_eq!(claim(5000, 12000).pay_base(), 12000);
}

#[test]
fn zero_amount_falls_back_to_base_pay() {
    // 批量登记缺省 amount=0 / 旧数据 → 回落岗位底薪（向后兼容）
    assert_eq!(claim(5000, 0).pay_base(), 5000);
}

#[test]
fn negative_amount_falls_back_to_base_pay() {
    // 负数登记额（历史脏数据/手工 SQL）不参与计算，回落底薪——
    // 否则 pay_base 为负会把 bonus 算成负数倒扣工资
    assert_eq!(claim(5000, -100).pay_base(), 5000);
}
