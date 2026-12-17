//! 魔力银行的 SQL 居所之一：活期「余额变动前结清累积利息」（0561）。
//!
//! 消费方：`economy_http/loans.rs`（活期存入 / 支取事务内、改余额之前调用）。
//!
//! 背景：活期结息改成「算不出 1 魔力就不推游标」后（见 worker
//! bank_demand_settle），小额账户的游标会停在几天前，累积天数对应的是
//! **当时的余额**。若直接改余额，当晚日结会按「新余额 × 旧天数」付息——
//! 先存 100 攒 30 天、再存 100 万，白得约 1000 魔力，且可反复操作。
//!
//! 本函数按旧余额把累积天数结清，再把游标推到今天。套利路径由此封死。
//! 口径与 worker 同式：floor(余额 × 年化bp × 天数 / 3,650,000)。

use crate::errors::{DomainError, DomainResult};

/// 累积利息（向下取整）。与 worker 结息 SQL 同式，是两处口径的锚。
pub fn demand_accrued(balance: i64, annual_bp: i32, days: i64) -> i64 {
    (balance as i128 * annual_bp as i128 * days as i128 / 3_650_000) as i64
}

/// 活期余额变动前结清累积利息并把游标推到今天（须在事务内调用）。
pub async fn settle_demand_accrued(
    tx: &mut sqlx::PgConnection,
    user_id: i64,
) -> DomainResult<()> {
    // 显式锁行并读旧余额。不用「CTE 里 FOR UPDATE」——行锁要落在
    // 一条会被执行的语句上，塞在可能为空的 CTE 里语义不可靠。
    // ⚠ `date - date` 在 PG 里返回 integer（INT4），必须显式 ::bigint——
    // 否则 sqlx 按 i64 解码直接报「mismatched types」，已开户用户的活期
    // 存/取整条 500（dev.15 实测：807 个存量账户全部中招）。
    let cur: Option<(i64, i64, i64, i32)> = sqlx::query_as(
        "SELECT id, balance, \
         (CURRENT_DATE - COALESCE(last_interest_date, \
          CURRENT_DATE))::bigint AS days, \
         annual_rate_bp \
         FROM bank_demand_accounts WHERE user_id = $1 FOR UPDATE",
    )
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    // 账户不存在 = 首次存入，无累积利息可结
    let Some((id, balance, days, annual_bp)) = cur else {
        return Ok(());
    };
    let interest = demand_accrued(balance, annual_bp, days);
    if interest > 0 {
        sqlx::query(
            "UPDATE bank_demand_accounts \
             SET balance = balance + $2, last_interest_date = CURRENT_DATE, \
                 updated_at = now() WHERE id = $1",
        )
        .bind(id)
        .bind(interest)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        sqlx::query(
            "INSERT INTO bank_interest_records \
             (user_id, kind, reference_id, amount, rate_bp) \
             VALUES ($1, 'demand', $2, $3, $4)",
        )
        .bind(user_id)
        .bind(id)
        .bind(interest)
        .bind(annual_bp)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    }
    // 无论是否结出利息都推进游标：余额即将变动，旧天数不能再留给新余额
    sqlx::query(
        "UPDATE bank_demand_accounts SET last_interest_date = CURRENT_DATE \
         WHERE id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::demand_accrued;

    #[test]
    fn accrued_matches_worker_formula() {
        // 1%/年，100 万存 30 天：1000000*100*30/3650000 = 821.9 → 821
        assert_eq!(demand_accrued(1_000_000, 100, 30), 821);
        // 套利场景：100 魔力攒 30 天 = 0.82 → 0（旧余额那段确实结不出利息）
        assert_eq!(demand_accrued(100, 100, 30), 0);
        // 36,499 攒 37 天 = 36.99 → 36（小额账户靠累积天数拿到利息）
        assert_eq!(demand_accrued(36_499, 100, 37), 36);
        assert_eq!(demand_accrued(0, 100, 365), 0);
    }

    #[test]
    fn accrued_never_overflows_i64_for_site_scale() {
        // 站点活期总额 3.3 亿量级；i128 中间量下 1 年也不会溢出。
        // 年化 1% 存满一年 = 本金的 1%：332,253,949 × 1% = 3,322,539
        assert_eq!(demand_accrued(332_253_949, 100, 365), 3_322_539);
    }
}
