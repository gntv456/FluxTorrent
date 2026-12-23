//! 速率留痕判据 + 告警线读取（2026-12-23 speed 误报根治，自 ledger_guard 拆出）。
//!
//! 入账钳制线与告警线是两条线：`credit_ceiling × secs_cap` 是**入账**防线
//! （防沉默铸币，被它扣留是正常工作），`speed_alarm_bps` 才是「超物理速率」
//! 的判定线。旧写法「held>0 即记 speed」把两者混为一谈——主站 236 条 speed
//! 事件用流水反推，真实折算速率最高 128 MB/s，无一达到 2 GiB/s 告警线。

/// 留痕判据（纯函数，单测覆盖）：本笔折算速率是否 ≥ 告警线。
///
/// 折算按**真实间隔**（不按 secs_cap 封顶）——24h 汇报一次的高带宽用户
/// 每笔都会超 2h 额度，旧写法「held>0 即记」把他整批记成超速（站长本人
/// 9 颗种全中）。
pub(in crate::jobs) fn over_alarm_rate(
    delta_up: i64,
    delta_down: i64,
    real_secs: i64,
    alarm_bps: i64,
) -> bool {
    // u128 防溢出：delta 可到 TiB 级（2^40），secs 可到 10^6 级。
    // 直接比字节：delta ≥ alarm_bps × real_secs ⇔ 折算速率 ≥ 告警线。
    (delta_up.max(delta_down).max(0) as u128)
        >= (alarm_bps.max(1) as u128).saturating_mul(real_secs.max(1) as u128)
}

/// 告警线（字节/秒）：`speed_alarm_bps`，缺省/非法时回落 128 MiB/s。
/// 夹在 [1 MiB/s, 1 TiB/s]，口径同 `credit_ceiling`。
pub(in crate::jobs) async fn alarm_ceiling<'c>(
    exec: impl sqlx::Executor<'c, Database = sqlx::Postgres>,
) -> i64 {
    let r = sqlx::query_scalar::<_, i64>(
        "SELECT NULLIF(value, '')::bigint FROM site_settings \
         WHERE name = 'speed_alarm_bps'",
    )
    .fetch_optional(exec)
    .await;
    match r {
        Ok(Some(v)) => v.clamp(1_048_576, 1_099_511_627_776),
        Ok(None) => 134_217_728,
        Err(e) => {
            tracing::warn!(?e, "告警线设定读取失败，回落 128 MiB/s");
            134_217_728
        }
    }
}

/// 单次 announce 可入账的速率上限（字节/秒）：`traffic_credit_max_bps`（0285）优先，
/// 回落 `speed_alarm_bps`（告警线），都缺省/非法时回落 128 MiB/s。
/// 夹在 [1 MiB/s, 1 TiB/s]：填 0 或非数字不得把全站流量清零，也不得放开成无上限。
///
/// 2026-10-07 二轮：旧硬回落 2 GiB/s（≈17 Gbps）远超任何家用宽带
/// （千兆满载约 125 MiB/s），等于默许 ~16× 注水——伪造者把每轮增量贴着
/// 上限报就能轻松做高 ratio。128 MiB/s 已是千兆级上限的合理上界，
/// 真需要放开（机房/数据中心做种）由后台显式配置，不靠缺省值。
pub(in crate::jobs) async fn credit_ceiling(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> i64 {
    const DEFAULT_BPS: i64 = 134_217_728; // 128 MiB/s
    let r = sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE( \
           MAX(CASE WHEN name = 'traffic_credit_max_bps' \
                    THEN NULLIF(value, '')::bigint END), \
           MAX(CASE WHEN name = 'speed_alarm_bps' \
                    THEN NULLIF(value, '')::bigint END), \
           134217728) \
         FROM site_settings \
         WHERE name IN ('traffic_credit_max_bps', 'speed_alarm_bps')",
    )
    .fetch_optional(&mut **tx)
    .await;
    match r {
        Ok(v) => v.unwrap_or(DEFAULT_BPS).clamp(1_048_576, 1_099_511_627_776),
        Err(e) => {
            tracing::warn!(?e, "速率上限设定读取失败，回落 128 MiB/s");
            DEFAULT_BPS
        }
    }
}
