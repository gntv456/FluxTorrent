//! 银行利率原语（从 economy.rs 按域拆出，守 300 行门禁）。
//!
//! 口径：活期与逾期罚息仍是「日利率万分比」；贷款正常期自 0554 起按**年化**计息
//! （18%/365 = 4.93bp 无法用整数日 bp 精确表示）。

/// 活期日利率（万分比）：0.01%/日
pub const DEMAND_RATE_BP: i32 = 1;

/// 贷款年化利率（万分比）：全期限统一 18%（2026-12-07 站长拍板）。
/// 旧的「日利率万分比」阶梯（8~22bp/日 = 年化 29.2%~80.3%）已废弃。
pub const LOAN_ANNUAL_BP: i32 = 1800;

pub const LOAN_TERMS: [i32; 5] = [7, 30, 90, 180, 365];

/// 贷款年化利率分档：合法期限一律 18%，非法期限 0（与存款阶梯同口径）。
pub fn loan_annual_bp(term_days: i32) -> i32 {
    if LOAN_TERMS.contains(&term_days) {
        LOAN_ANNUAL_BP
    } else {
        0
    }
}

/// 规则覆盖版贷款年化利率（万分比）：读 rule_bank_loan_annual（空 = 内置 18%）。
/// 规则值域 [0, 1]（小数）→ bp = round(v * 10000)。
/// 旧键 rule_bank_loan_daily（日利率小数）自 0554 起不再参与求值。
pub async fn loan_annual_bp_with_rules(
    db: &sqlx::PgPool,
    term_days: i32,
) -> i32 {
    let expr: Option<String> = sqlx::query_scalar(
        "SELECT value FROM site_settings WHERE name = 'rule_bank_loan_annual'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .map(|v: String| v.trim().to_string())
    .filter(|v| !v.is_empty());
    let Some(expr) = expr else {
        return loan_annual_bp(term_days);
    };
    let vars: std::collections::HashMap<&str, f64> =
        [("term_days", term_days as f64)].into_iter().collect();
    let spec = crate::rules_engine::RuleSpec {
        key: "bank.loan_annual_rate",
        vars: &["term_days"],
        fallback: loan_annual_bp(term_days) as f64 / 10_000.0,
        min: 0.0,
        max: 1.0,
    };
    let v = crate::rules_engine::eval(&expr, &spec, &vars);
    (v * 10_000.0).round() as i32
}

/// 活期结息（整数火花，向下取整防超发）：本金 × 日利率 × 天数
/// （活期批量结息的权威实现在 worker/bank_jobs 的 SQL 内联计算；
///  此函数保留作口径参考与单测基准，防止两处公式漂移）
#[cfg_attr(not(test), allow(dead_code))]
pub fn demand_interest(principal: i64, rate_bp: i32, days: i64) -> i64 {
    principal * rate_bp as i64 * days / 10_000
}

/// 贷款计息（整数火花，向上取整防逃息）：本金 × 日利率 × 天数
/// 仅剩逾期罚息（bank_overdue_penalty_bp，仍是日利率万分比）作口径参考；
/// 正常期贷款计息走 loan_interest_annual（年化口径）。
#[cfg_attr(not(test), allow(dead_code))]
pub fn loan_interest(principal: i64, rate_bp: i32, days: i64) -> i64 {
    (principal * rate_bp as i64 * days + 9_999) / 10_000
}

/// 贷款计息（年化口径，向上取整防逃息）：本金 × 年化 bp × 天数 / (10000 × 365)
/// 与 worker bank_loan_interest 的 SQL 同口径（(x + 3649999) / 3650000）。
pub fn loan_interest_annual(principal: i64, annual_bp: i32, days: i64) -> i64 {
    (principal * annual_bp as i64 * days + 3_649_999) / 3_650_000
}

/// 定期提前支取手续费（万分比）
pub fn early_penalty(principal: i64, penalty_bp: i32) -> i64 {
    principal * penalty_bp as i64 / 10_000
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demand_interest_floors() {
        // 10000 火花 @0.01%/日 × 3 天 = 3
        assert_eq!(demand_interest(10_000, 1, 3), 3);
        // 99 火花 @0.01%/日 × 1 天 = 0.0099 → 0（防超发）
        assert_eq!(demand_interest(99, 1, 1), 0);
    }

    #[test]
    fn loan_interest_ceils() {
        // 10000 火花 @0.08%/日 × 7 天 = 56
        assert_eq!(loan_interest(10_000, 8, 7), 56);
        // 10000 火花 @0.12%/日 × 30 天 = 360
        assert_eq!(loan_interest(10_000, 12, 30), 360);
        // 9999 火花 @0.12%/日 × 1 天 = 11.9988 → 12（防逃息进位）
        assert_eq!(loan_interest(9_999, 12, 1), 12);
        assert_eq!(loan_interest(0, 12, 30), 0);
    }

    #[test]
    fn loan_interest_annual_ceils() {
        // 10000 火花 @18%/年 × 365 天 = 1800（整年恰好）
        assert_eq!(loan_interest_annual(10_000, 1800, 365), 1800);
        // 10000 火花 @18%/年 × 30 天 = 147.9 → 148
        assert_eq!(loan_interest_annual(10_000, 1800, 30), 148);
        // 9999 火花 @18%/年 × 1 天 = 4.93 → 5（防逃息进位）
        assert_eq!(loan_interest_annual(9_999, 1800, 1), 5);
        assert_eq!(loan_interest_annual(0, 1800, 30), 0);
    }

    #[test]
    fn loan_annual_rate_flat_18pct() {
        // 2026-12-07 站长拍板：贷款全期限统一年化 18%
        assert_eq!(loan_annual_bp(7), 1800);
        assert_eq!(loan_annual_bp(365), 1800);
        assert_eq!(loan_annual_bp(45), 0);
    }

    #[test]
    fn early_penalty_math() {
        // 10000 火花提前支取 @0.50% = 50
        assert_eq!(early_penalty(10_000, 50), 50);
    }
}
