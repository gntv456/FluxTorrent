//! 活期与定期结算：活期复利结息、定期每日结息、定期到期自动结清。

use sqlx::PgPool;

/// 活期结息：利息滚入活期本金（复利）+ 利息明细。
/// last_interest_date < 今天 的账户按天数补结；幂等靠日期游标。
/// 0561 起按**年化万分比**计息（annual_rate_bp，100 = 1%/年）：
/// 日息 = floor(余额 × 年化 / 365 / 10000)。
///
/// 零息不推游标（2026-12-08）：旧口径「利息为 0 也推进游标」在年化 1% 下会让
/// 余额 < 36,500 的账户**永久零利息**（每天算出 0 且天数被吞掉）。现网 96 个
/// 有余额账户里 25 个落在这个区间。改为零息时保留天数，攒够 1 魔力那天一次结清。
/// 对每天都能算出 ≥1 的大额账户零影响（它们本就逐日结清，口径仍是按日复利）。
pub async fn bank_demand_settle(db: &PgPool) -> anyhow::Result<u64> {
    let res = sqlx::query(
        r#"
        WITH due AS (
            SELECT a.id, a.user_id, a.balance, a.annual_rate_bp,
                   a.last_interest_date AS seen_date,
                   (CURRENT_DATE
                    - COALESCE(a.last_interest_date, CURRENT_DATE)) AS days
            FROM bank_demand_accounts a
            -- 被封/已注销的账号不再计息（0285）：旧版无此 join，
            -- 封禁后利息照发并 1:1 兑回火花，等于给被封账号留了台提款机
            JOIN users u ON u.id = a.user_id AND u.status < 2
            WHERE a.balance > 0
              -- P-86：NULL 游标行旧版被永久跳过（活期利息再也发不出）；
              -- 按 0 天处理并同步修复游标，自明日起正常复利
              AND (a.last_interest_date IS NULL
                   OR a.last_interest_date < CURRENT_DATE)
        ),
        calc AS (
            SELECT id, user_id, annual_rate_bp, seen_date, days,
                   (balance * annual_rate_bp * days
                    / 3650000)::bigint AS interest
            FROM due
        ),
        upd AS (
            -- 只推进「今日算出利息」或「游标为 NULL（修复残留）」的行；
            -- 算出 0 的保留游标，天数累积到够 1 魔力再结。
            -- seen_date 是 CAS：读取后若用户存取已把游标推进（api
            -- settle_demand_accrued），此处 0 行——旧快照的天数不会再付一次。
            UPDATE bank_demand_accounts a
            SET balance = a.balance + c.interest,
                last_interest_date = CURRENT_DATE,
                updated_at = now()
            FROM calc c
            WHERE a.id = c.id
              AND (c.interest > 0 OR a.last_interest_date IS NULL)
              AND a.last_interest_date IS NOT DISTINCT FROM c.seen_date
            RETURNING a.id
        )
        INSERT INTO bank_interest_records (user_id, kind, reference_id, amount, rate_bp)
        SELECT c.user_id, 'demand', c.id, c.interest, c.annual_rate_bp
        FROM calc c JOIN upd ON upd.id = c.id AND c.interest > 0
        "#,
    )
    .execute(db)
    .await?;
    Ok(res.rows_affected())
}

/// 定期每日结息（settle_mode='daily'）：按日利率把利息发到用户余额，到期只还本。
/// 日利率 = 年化 rate / 365，整数向下取整；幂等靠 last_interest_date 游标 + ledger 幂等键。
pub async fn bank_fixed_daily_settle(db: &PgPool) -> anyhow::Result<u64> {
    // rate 是 NUMERIC，sqlx 不直接解 NUMERIC→f64，取 text 自行解析；
    // maturity 一并取回，供循环内把结算终点截断到到期日（防到期后补跑多付利息）
    let rows: Vec<(i64, i64, i64, String, chrono::NaiveDate, chrono::NaiveDate)> = sqlx::query_as(
        "SELECT id, user_id, amount, rate::text, COALESCE(last_interest_date, (start_at::date - 1)), maturity_at::date \
         FROM bank_deposits \
         WHERE status = 0 AND settle_mode = 'daily' \
           AND COALESCE(last_interest_date, (start_at::date - 1)) < LEAST(CURRENT_DATE, maturity_at::date) \
         LIMIT $1",
    )
    .bind(crate::jobs::JOB_BATCH)
    .fetch_all(db)
    .await?;
    let mut count = 0u64;
    for (id, user_id, amount, rate_text, last_date, maturity) in rows {
        let annual_rate: f64 = rate_text.parse().unwrap_or(0.0);
        // 审计修复（末日利息）：结算终点截断到 LEAST(今天, maturity)——到期后 worker
        // 补跑/重试时不再按「今天」多计到期日至补跑日之间的利息（多付部分无法追回）。
        // （SELECT 侧已用 LEAST 过滤欠结行，此处是对「游标落后跨过到期日」的行兜底。）
        let today = chrono::Utc::now().date_naive();
        let end = if maturity < today { maturity } else { today };
        let days = end.signed_duration_since(last_date).num_days().max(0);
        if days == 0 {
            continue;
        }
        // 年化 → 日息，向下取整防超发；与 maturity_interest 全期口径一致
        let interest = ((amount as f64) * annual_rate * (days as f64) / 365.0)
            .floor() as i64;
        // 2026-12-07 加固：小额存单每日利息不足 1 魔力时**不推进游标**——
        // 旧口径照推 last_interest_date，天数被逐日吞掉 ⇒ 这类存单永久零利息。
        // 不推进则天数累积到够 1 魔力那天一次结清（口径仍是「按天累计」）。
        if interest == 0 {
            continue;
        }
        let mut tx = db.begin().await?;
        let updated = sqlx::query(
            "UPDATE bank_deposits SET paid_interest = paid_interest + $2, last_interest_date = $3 \
             WHERE id = $1 AND status = 0 AND COALESCE(last_interest_date, (start_at::date - 1)) = $4",
        )
        .bind(id)
        .bind(interest)
        .bind(end)
        .bind(last_date)
        .execute(&mut *tx)
        .await?;
        if updated.rows_affected() == 0 {
            tx.rollback().await?;
            continue;
        }
        if interest > 0 {
            let idem = format!("fixed_daily:{}:{}", id, end.format("%Y%m%d"));
            let exists: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM spark_ledger \
                 WHERE idempotency_key = $1)",
            )
            .bind(&idem)
            .fetch_one(&mut *tx)
            .await?;
            if !exists {
                let balance: i64 = sqlx::query_scalar(
                    "SELECT spark_balance FROM users WHERE id = $1 FOR UPDATE",
                )
                .bind(user_id)
                .fetch_one(&mut *tx)
                .await?;
                sqlx::query(
                    "INSERT INTO spark_ledger (id, user_id, amount, kind, ref_type, ref_id, idempotency_key, balance_after) \
                     VALUES (nextval('spark_ledger_id_seq'), $1, $2, 'bank_fixed_interest', 'bank', $3, $4, $5)",
                )
                .bind(user_id)
                .bind(interest)
                .bind(id)
                .bind(&idem)
                .bind(crate::balance_guard::checked_balance(balance, interest)?)
                .execute(&mut *tx)
                .await?;
                sqlx::query(
                    "UPDATE users SET spark_balance = \
                 spark_balance + $2 WHERE id = $1",
                )
                .bind(user_id)
                .bind(interest)
                .execute(&mut *tx)
                .await?;
                sqlx::query(
                    "INSERT INTO bank_interest_records (user_id, kind, reference_id, amount, rate_bp) \
                     VALUES ($1, 'fixed', $2, $3, 0)",
                )
                .bind(user_id)
                .bind(id)
                .bind(interest)
                .execute(&mut *tx)
                .await?;
            }
        }
        tx.commit().await?;
        count += 1;
    }
    Ok(count)
}

/// 定期到期自动结清（幂等键 = withdraw:{deposit_id}，与手动支取同键防双发）。
/// daily 模式：利息已按日发过，到期只还本；maturity 模式：本息一次付清。
pub async fn bank_fixed_mature(db: &PgPool) -> anyhow::Result<u64> {
    let rows: Vec<(i64, i64, i64, i64, i64, String)> = sqlx::query_as(
        "SELECT id, user_id, amount, interest, paid_interest, settle_mode FROM bank_deposits \
         WHERE status = 0 AND maturity_at <= now() LIMIT $1",
    )
    .bind(crate::jobs::JOB_BATCH)
    .fetch_all(db)
    .await?;
    let mut count = 0u64;
    for (id, user_id, amount, interest, paid_interest, mode) in rows {
        let daily = mode == "daily";
        let final_interest = if daily { 0 } else { interest };
        let mut tx = db.begin().await?;
        let updated = sqlx::query(
            "UPDATE bank_deposits SET status = 1, \
             settled_at = now() WHERE id = $1 AND status = 0",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        if updated.rows_affected() == 0 {
            tx.rollback().await?;
            continue;
        }
        let idem = format!("withdraw:{}", id);
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM spark_ledger WHERE \
             idempotency_key = $1)",
        )
        .bind(&idem)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            let balance: i64 = sqlx::query_scalar(
                "SELECT spark_balance FROM users WHERE id = $1 FOR UPDATE",
            )
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await?;
            let payable = amount + final_interest;
            sqlx::query(
                "INSERT INTO spark_ledger (id, user_id, amount, kind, idempotency_key, balance_after) \
                 VALUES (nextval('spark_ledger_id_seq'), $1, $2, 'bank_withdraw', $3, $4)",
            )
            .bind(user_id)
            .bind(payable)
            .bind(&idem)
            .bind(crate::balance_guard::checked_balance(balance, payable)?)
            .execute(&mut *tx)
            .await?;
            sqlx::query(
                "UPDATE users SET spark_balance = \
             spark_balance + $2 WHERE id = $1",
            )
            .bind(user_id)
            .bind(payable)
            .execute(&mut *tx)
            .await?;
            if final_interest > 0 {
                sqlx::query(
                    "INSERT INTO bank_interest_records (user_id, kind, reference_id, amount, rate_bp) \
                     VALUES ($1, 'fixed', $2, $3, 0)",
                )
                .bind(user_id)
                .bind(id)
                .bind(final_interest)
                .execute(&mut *tx)
                .await?;
            }
            sqlx::query(
                                "INSERT INTO messages (sender_id, receiver_id, \
                 subject, body) VALUES (NULL, $1, $2, $3)",
            )
            .bind(user_id)
            .bind("银行存款到期通知")
            .bind(if daily {
                format!(
                    "您的定期存款已到期，本金 {amount} 魔力已返还；存期内已按日发放利息共 {paid_interest} 魔力。"
                )
            } else if final_interest > 0 {
                format!(
                    "您的定期存款已到期，本金 {amount} 魔力与利息 {interest} 魔力已自动返还到您的账户。"
                )
            } else {
                // 0555 重算后部分老存单的到期利息为 0（存期内已按日领过利息），
                // 文案不再写「利息 0 魔力」这种看着像出错的句子。
                format!(
                    "您的定期存款已到期，本金 {amount} 魔力已自动返还到您的账户（本期利息已在存期内发放完毕）。"
                )
            })
            .execute(&mut *tx)
            .await?;
            count += 1;
        }
        tx.commit().await?;
    }
    Ok(count)
}
