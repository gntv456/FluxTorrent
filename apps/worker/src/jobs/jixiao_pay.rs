//! 绩效发薪分支（绩效完善批拆件，守 jixiao_loop 行数门）。
//! 从 jixiao_settle_loop 的达标分支按域外移：加成计算 + CAS 推进 +
//! 幂等入账 + 达标 PM。未达标分支（status=2 + 平实文案）留在原文件。
//!
//! 纪律不变：调用方持有事务，本文件所有查询都跑在传入的 tx 上——
//! 状态推进与发薪同事务（崩溃整体回滚）的口径原样保留。

use sqlx::PgPool;

/// 达标发薪：加成 → CAS 推进登记行 status=1 → 幂等入账 → PM。
/// 返回 Ok(false) = CAS 失败（已被并发结算），调用方回滚跳过。
pub(crate) async fn pay_qualified(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    db: &PgPool,
    p: &super::jixiao_loop::PendingClaim,
    metrics: &serde_json::Value,
    site_step: i64,
    site_pct: i64,
    prev: &str,
) -> anyhow::Result<bool> {
    // 达标月数（含本期）：历史 status=1 行数 + 1
    let months_before: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM jixiao_claims WHERE \
         user_id = $1 AND type_id = $2 AND status = 1",
    )
    .bind(p.user_id)
    .bind(p.type_id)
    .fetch_one(&mut **tx)
    .await
    .unwrap_or(0);
    // 岗位级加成优先（jixiao_types.bonus_rules：admin 表单「每 N 月 +M%」），
    // 未配置/非法回落全站 site_settings——与 API 侧 jixiao_bonus 同口径
    let (step, pct) = match p.bonus_rules.as_object().map(|r| {
        (
            r.get("months_per_step").and_then(|v| v.as_i64()),
            r.get("percent_per_step").and_then(|v| v.as_i64()),
        )
    }) {
        Some((Some(s), Some(pc))) if s > 0 && pc >= 0 => (s, pc),
        _ => (site_step, site_pct),
    };
    // 实发基数：登记定薪优先，回落岗位底薪（与 API 自领口同口径）
    let pay = p.pay_base();
    let bonus = pay * pct / 100 * ((months_before + 1) / step);
    let total = pay + bonus;

    // CAS：与用户补领互斥（先到先得）
    let upd = sqlx::query(
        "UPDATE jixiao_claims SET status = 1, settled_at = now(), \
                amount = $2, bonus_paid = $3, metrics_at_settle = $4, \
                metrics_snapshot = metrics_snapshot \
                  || '{\"settle_by\":\"worker\"}'::jsonb \
         WHERE id = $1 AND settled_at IS NULL AND status = 0",
    )
    .bind(p.id)
    .bind(total)
    .bind(bonus)
    .bind(metrics)
    .execute(&mut **tx)
    .await?
    .rows_affected();
    if upd == 0 {
        return Ok(false);
    }
    if total > 0 {
        let idem = format!("jixiao:settle:{}", p.id);
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM \
             spark_ledger WHERE idempotency_key = $1)",
        )
        .bind(&idem)
        .fetch_one(&mut **tx)
        .await?;
        if !exists {
            let balance: i64 = sqlx::query_scalar(
                "SELECT spark_balance FROM \
                 users WHERE id = $1 FOR UPDATE",
            )
            .bind(p.user_id)
            .fetch_one(&mut **tx)
            .await?;
            sqlx::query(
                "INSERT INTO spark_ledger \
                 (id, user_id, amount, kind, idempotency_key, balance_after) \
                 VALUES (nextval('spark_ledger_id_seq'), $1, $2, \
                 'jixiao_reward', $3, $4)",
            )
            .bind(p.user_id)
            .bind(total)
            .bind(&idem)
            .bind(crate::balance_guard::checked_balance(balance, total)?)
            .execute(&mut **tx)
            .await?;
            sqlx::query(
                "UPDATE users SET \
                 spark_balance = spark_balance + $2 WHERE id = $1",
            )
            .bind(p.user_id)
            .bind(total)
            .execute(&mut **tx)
            .await?;
        }
    }
    let _ = sqlx::query(
        "INSERT INTO messages (sender_id, receiver_id, \
         subject, body) VALUES (NULL, $1, $2, $3)",
    )
    .bind(p.user_id)
    .bind("绩效考核工资已发放")
    .bind(format!(
        "你本期（{}）的「{}」考核已达标，工资 {} 魔力（含连续达标加成 {}）已自动发放到账。",
        prev, p.name, total, bonus
    ))
    .execute(&mut **tx)
    .await;
    let _ = db; // 保留形参以对齐调用侧签名（未来归档口径需要连接级查询）
    Ok(true)
}
