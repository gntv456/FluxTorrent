//! 绩效自领的终态文案映射（2026-12-07 薪资实测批拆件，守 jixiao_claim
//! 行数门禁）。纯逻辑零 SQL（H 层新文件不得带 SQL，FRAME §2）。
//!
//! 文案按终态分（2026-12-07 薪资实测）：此前只看 settled_at 是否非空，
//! worker 判未达标（status=2，未发钱）的行也回「本期工资已发放」——
//! 用户以为钱到账了。

use crate::errors::{DomainError, DomainResult};

/// 已结算登记行的 status → 自领被拒的原因。
/// Ok(()) = 未结算（None），可继续领取。
pub(super) fn settled_rejection(settled: Option<i16>) -> DomainResult<()> {
    match settled {
        None => Ok(()),
        Some(1) => Err(DomainError::Validation(
            "本期工资已发放（自动结算或本人领取）".into(),
        )),
        Some(2) => Err(DomainError::Validation(
            "本期考核未达标，工资未发放（可查看站内信了解详情）".into(),
        )),
        Some(_) => Err(DomainError::Validation(
            "本期登记已撤销或已结算，无法领取".into(),
        )),
    }
}

/// 本期实发基数：登记定薪优先，回落岗位底薪。
///
/// 定薪口径（2026-12-07 薪资实测缺口①）：登记行 amount>0 = 管理组给此人
/// 本期定的薪（单人登记口 0~3×底薪），优先于岗位底薪；amount<=0（批量登记
/// 缺省/旧数据/脏数据）回落岗位底薪。此前三条发薪路径全读岗位底薪，登记
/// 时定的薪只存库不参与计算——「薪资不能自定义」的真相。worker 侧
/// PendingClaim::pay_base 同口径。
pub(super) fn resolve_pay_base(assigned: i64, type_base_pay: i64) -> i64 {
    if assigned > 0 {
        assigned
    } else {
        type_base_pay
    }
}
