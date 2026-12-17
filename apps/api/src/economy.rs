//! 火花经济领域层（M11/M12，方案 §4.2 旧站口径）。
//! 纪律（§5.6）：一切动账经 ledger 流水；余额只是快照。

use chrono::{Datelike, Duration, Utc};

// 银行利率原语（活期/罚息日利率、贷款年化、提前支取手续费）2026-12-17 归位
// features/bank/domain；这里整体再导出，调用方仍写 crate::economy::xxx。
pub use crate::features::bank::domain::bank::*;

// ============ 银行规则（M11 旧站口径：7/30/90/180/365 天定期） ============

/// 定期利率（年化）——内置阶梯是**回退默认**；
/// 站长配置 rule_bank_term_rate 表达式（规则包 M3）后按公式求值
/// （lint 白名单：算术/比较/min/max，变量 term_days；失败回落阶梯并告警）。
/// 2026-12-08 站长拍板：定期年化封顶 3%，且逐档递增、长存明显更划算
/// （0.5/0.8/1.2/2/3%）。前一日口径 0.5/1/2/3/4% 的 30→90 天与 180→365 天
/// 两段差距过小，短期限性价比偏高，起不到「引导长存」的作用。
pub fn term_rate(term_days: i32) -> f64 {
    match term_days {
        7 => 0.005,
        30 => 0.008,
        90 => 0.012,
        180 => 0.02,
        365 => 0.03,
        _ => 0.0,
    }
}

/// 规则覆盖版 term_rate：读 rule_bank_term_rate（空 = 内置阶梯）。
/// 求值失败/越域由 rules_engine 回落（fallback = 该期限的阶梯值）。
pub async fn term_rate_with_rules(db: &sqlx::PgPool, term_days: i32) -> f64 {
    let expr: Option<String> = sqlx::query_scalar(
        "SELECT value FROM site_settings WHERE name = 'rule_bank_term_rate'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .map(|v: String| v.trim().to_string())
    .filter(|v| !v.is_empty());
    let Some(expr) = expr else {
        return term_rate(term_days);
    };
    let vars: std::collections::HashMap<&str, f64> =
        [("term_days", term_days as f64)].into_iter().collect();
    let spec = crate::rules_engine::RuleSpec {
        key: "bank.term_rate",
        vars: &["term_days"],
        fallback: term_rate(term_days),
        min: 0.0,
        max: 1.0,
    };
    crate::rules_engine::eval(&expr, &spec, &vars)
}

/// 到期利息（整数火花，向下取整防超发）——规则覆盖版：利率走 term_rate_with_rules
pub async fn maturity_interest_with_rules(
    db: &sqlx::PgPool,
    principal: i64,
    term_days: i32,
) -> i64 {
    let rate = term_rate_with_rules(db, term_days).await;
    ((principal as f64) * rate * (term_days as f64) / 365.0).floor() as i64
}

/// 到期利息（整数火花，向下取整防超发）
pub fn maturity_interest(principal: i64, term_days: i32) -> i64 {
    let rate = term_rate(term_days);
    ((principal as f64) * rate * (term_days as f64) / 365.0).floor() as i64
}

#[allow(dead_code)]
pub fn maturity_date(
    start: chrono::DateTime<Utc>,
    term_days: i32,
) -> chrono::DateTime<Utc> {
    start + Duration::days(term_days as i64)
}

pub const VALID_TERMS: [i32; 5] = [7, 30, 90, 180, 365];

// ============ 站免池（M13 旧站口径：月累计 200 万触发次月全局双免） ============

pub const MAGIC_POOL_GOAL: i64 = 2_000_000;

/// 站免池的月桶标签。**必须按站点日界（北京自然月）**切：
/// 界面写的是「当月累计捐赠…下月 1-3 号开启」与「本月捐赠榜」，worker 的
/// 「上月达标」判定也是 `Utc::now() + 8h` 的北京日。原先这里直接取 UTC 的
/// 年/月 ⇒ 每月 1 号 00:00-08:00（北京）入的税落进**上一个自然月**的桶：
/// 上月被虚增（可能提前触发全局双免），本月进度与捐赠榜同时少账。
pub fn pool_month(t: chrono::DateTime<Utc>) -> String {
    let site = t + chrono::Duration::hours(8);
    format!("{:04}-{:02}", site.year(), site.month())
}

/// 上月达标 → 本月 1-3 号开启全局双免
#[allow(dead_code)]
pub fn pool_promo_window(
    now: chrono::DateTime<Utc>,
) -> Option<(chrono::DateTime<Utc>, chrono::DateTime<Utc>)> {
    let day = now.day();
    if (1..=3).contains(&day) {
        let month_start = now.date_naive().and_hms_opt(0, 0, 0)?;
        let start =
            chrono::DateTime::from_naive_utc_and_offset(month_start, Utc);
        Some((start, start + Duration::days(3)))
    } else {
        None
    }
}

// ============ 赠送税（0078：礼物/众筹抽税入站免池，Gazelle 奖池税口径） ============

/// 赠送税额：amount × gift_tax_bp / 10000，向下取整；税率为 0 时免税。
/// 税基是「用户实付金额」，收款方拿 amount - tax。
pub fn gift_tax(amount: i64, tax_bp: i32) -> i64 {
    if amount <= 0 || tax_bp <= 0 {
        return 0;
    }
    (amount as i128 * tax_bp as i128 / 10_000) as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pool_month_follows_site_boundary() {
        use chrono::Datelike;
        let at = |s: &str| {
            chrono::DateTime::parse_from_rfc3339(s)
                .unwrap()
                .with_timezone(&chrono::Utc)
        };
        // 北京 2026-11-01 07:59（= UTC 10-31 23:59）：按 UTC 还算 10 月，
        // 按站点日界已是 11 月 —— 池子必须落 2026-11。落错桶的后果是把这
        // 8 小时的税虚增到上月，可能提前触发全局双免，而本月进度同时少账。
        assert_eq!(pool_month(at("2026-10-31T23:59:00Z")), "2026-11");
        // 北京 2026-10-31 23:59（= UTC 15:59）仍属 10 月。
        assert_eq!(pool_month(at("2026-10-31T15:59:00Z")), "2026-10");
        // 与 worker 的上月判定同界（promos.rs 用 `Utc::now() + 8h` 取月）。
        let shifted = at("2026-10-31T23:59:00Z") + chrono::Duration::hours(8);
        assert_eq!(
            pool_month(at("2026-10-31T23:59:00Z")),
            format!("{:04}-{:02}", shifted.year(), shifted.month())
        );
    }

    #[test]
    fn gift_tax_rates() {
        // 缺省 5%：1000 → 50，到账 950
        assert_eq!(gift_tax(1000, 500), 50);
        // 免税
        assert_eq!(gift_tax(1000, 0), 0);
        // 向下取整：999 × 5% = 49.95 → 49
        assert_eq!(gift_tax(999, 500), 49);
        // 小额不产生税（<1/税率）
        assert_eq!(gift_tax(19, 500), 0);
        assert_eq!(gift_tax(20, 500), 1);
        // 负数防御
        assert_eq!(gift_tax(-100, 500), 0);
    }

    #[test]
    fn interest_math() {
        // 10000 火花存 365 天 @3%：10000*0.03 = 300
        assert_eq!(maturity_interest(10000, 365), 300);
        // 10000 存 30 天 @0.8%：10000*0.008*30/365 = 6.57 → 6
        assert_eq!(maturity_interest(10000, 30), 6);
        // 10000 存 90 天 @1.2%：10000*0.012*90/365 = 29.58 → 29
        assert_eq!(maturity_interest(10000, 90), 29);
        // 10000 存 7 天 @0.5%：10000*0.005*7/365 = 0.95 → 0（向下取整防超发）
        assert_eq!(maturity_interest(10000, 7), 0);
        assert_eq!(maturity_interest(0, 365), 0);
    }

    #[test]
    fn term_rate_capped_at_3pct_and_monotonic() {
        // 2026-12-08 站长拍板：定期年化封顶 3%，且逐档严格递增
        for t in VALID_TERMS {
            assert!(term_rate(t) <= 0.03, "term {t} 超 3%");
            assert!(term_rate(t) > 0.0, "term {t} 应有利率");
        }
        let mut prev = 0.0;
        for t in VALID_TERMS {
            assert!(term_rate(t) > prev, "term {t} 利率未高于更短档（{prev}）");
            prev = term_rate(t);
        }
        assert_eq!(term_rate(365), 0.03);
        assert_eq!(term_rate(7), 0.005);
    }

    #[test]
    fn invalid_term_zero_rate() {
        assert_eq!(term_rate(45), 0.0);
        assert_eq!(maturity_interest(10000, 45), 0);
    }

    #[test]
    fn pool_month_format() {
        let t = chrono::NaiveDate::from_ymd_opt(2026, 9, 15)
            .unwrap()
            .and_hms_opt(0, 0, 0)
            .unwrap();
        assert_eq!(
            pool_month(chrono::DateTime::from_naive_utc_and_offset(t, Utc)),
            "2026-09"
        );
    }

    #[test]
    fn pool_window_only_first_3_days() {
        let d1 = chrono::NaiveDate::from_ymd_opt(2026, 10, 1)
            .unwrap()
            .and_hms_opt(12, 0, 0)
            .unwrap();
        assert!(pool_promo_window(
            chrono::DateTime::from_naive_utc_and_offset(d1, Utc)
        )
        .is_some());
        let d5 = chrono::NaiveDate::from_ymd_opt(2026, 10, 5)
            .unwrap()
            .and_hms_opt(12, 0, 0)
            .unwrap();
        assert!(pool_promo_window(
            chrono::DateTime::from_naive_utc_and_offset(d5, Utc)
        )
        .is_none());
    }
}
