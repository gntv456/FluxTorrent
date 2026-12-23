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

/// reset 留痕判据（纯函数，单测覆盖）：本次 refused 要不要记 `reset:{torrent}`。
///
/// 两种 refused 必须分开：
///   A. `anchor_for` 判的「下降但新值仍很大」（800 GiB→500 GiB）——真搬基线；
///   B. 频次闸判的「近零重置 24h 内第二次」（`freq_gate`）——客户端累计读数
///      在 0 与非零之间抖动（qBittorrent 辅种 / recheck 的常态）。主站实测
///      95 条 reset 待办里 94 条是 B、83 条此刻读数双侧为 0，无一在吃增量。
/// B 只钉锚点（本笔按 0 入账，防线照常），仅当上报值本身不小（真想借重置
/// 吃一大口）才留痕——判据与 A 同尺：新值 > `reset_accept_bytes`。
pub(in crate::jobs) fn reset_worth_noting(
    refused: bool,
    freq_gate: bool,
    ev_up: i64,
    ev_down: i64,
    reset_accept_bytes: i64,
) -> bool {
    if !refused {
        return false;
    }
    !freq_gate || ev_up > reset_accept_bytes || ev_down > reset_accept_bytes
}

/// 告警线缺省值：出厂 `speed_alarm_bps`（2 GiB/s）。必须 ≥ 入账钳制线
/// （128 MiB/s）——两条线一旦倒挂，「被入账扣留」就等于「超告警线」，
/// 2026-12-23 根治的误报会原样复发。
const DEFAULT_ALARM_BPS: i64 = 2_147_483_648;

/// 入账钳制线缺省值：128 MiB/s，千兆级上限的合理上界（见 [`ceilings`] 文档）。
const DEFAULT_CREDIT_BPS: i64 = 134_217_728;

/// 入账钳制线 + 告警线，一次查询读出。
///
/// 入账线：`traffic_credit_max_bps` 优先，回落 `speed_alarm_bps`，都缺省时
/// 128 MiB/s（0285 的回落链，别丢）。
/// 告警线：`speed_alarm_bps`，缺省 2 GiB/s；再取 `max(告警线, 入账线)`——
/// 站长若把告警线配得比入账线还低，两条线倒挂会让「被入账扣留」自动等于
/// 「超告警线」，2026-12-23 根治的误报原样复发。入账钳制永远不该自动
/// 产生作弊留痕。
///
/// 2026-10-07 二轮：入账线旧硬回落 2 GiB/s（≈17 Gbps）远超任何家用宽带
/// （千兆满载约 125 MiB/s），等于默许 ~16× 注水——伪造者把每轮增量贴着
/// 上限报就能轻松做高 ratio。真需要放开（机房/数据中心做种）由后台显式
/// 配置，不靠缺省值。两条线都夹在 [1 MiB/s, 1 TiB/s]：填 0 或非数字不得
/// 把全站流量清零，也不得放开成无上限。
pub(in crate::jobs) async fn ceilings<'c>(
    exec: impl sqlx::Executor<'c, Database = sqlx::Postgres>,
) -> (i64, i64) {
    let r = sqlx::query_as::<_, (Option<i64>, Option<i64>)>(
        "SELECT MAX(CASE WHEN name = 'traffic_credit_max_bps' \
                    THEN NULLIF(value, '')::bigint END), \
               MAX(CASE WHEN name = 'speed_alarm_bps' \
                    THEN NULLIF(value, '')::bigint END) \
         FROM site_settings \
         WHERE name IN ('traffic_credit_max_bps', 'speed_alarm_bps')",
    )
    .fetch_one(exec)
    .await;
    let (credit_raw, alarm_raw) = match r {
        Ok((c, a)) => (c, a),
        Err(e) => {
            tracing::warn!(?e, "速率上限设定读取失败，回落出厂值");
            (None, None)
        }
    };
    resolve_ceilings(credit_raw, alarm_raw)
}

/// 两条线的回落/钳制/防倒挂（纯函数，单测覆盖）。
pub(in crate::jobs) fn resolve_ceilings(
    credit_raw: Option<i64>,
    alarm_raw: Option<i64>,
) -> (i64, i64) {
    let credit = credit_raw
        .or(alarm_raw)
        .unwrap_or(DEFAULT_CREDIT_BPS)
        .clamp(1_048_576, 1_099_511_627_776);
    let alarm = alarm_raw
        .unwrap_or(DEFAULT_ALARM_BPS)
        .clamp(1_048_576, 1_099_511_627_776)
        .max(credit);
    (credit, alarm)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIB: i64 = 1024 * 1024;

    #[test]
    fn factory_defaults_are_credit_128m_and_alarm_2g() {
        let (c, a) = resolve_ceilings(None, None);
        assert_eq!((c, a), (128 * MIB, 2048 * MIB));
    }

    /// 0285 回落链：只配了告警线 ⇒ 入账线跟着告警线。
    #[test]
    fn credit_falls_back_to_alarm_when_unset() {
        let (c, _) = resolve_ceilings(None, Some(4 * 1024 * MIB));
        assert_eq!(c, 4 * 1024 * MIB);
    }

    /// 倒挂防线：告警线配得比入账线低 ⇒ 抬到入账线。
    #[test]
    fn alarm_below_credit_is_lifted_to_credit() {
        let (c, a) = resolve_ceilings(Some(200 * MIB), Some(1 * MIB));
        assert_eq!(a, c);
        assert_eq!(c, 200 * MIB);
    }

    /// 非法值（0 / 负数）钳到下界，不得把流量清零。
    #[test]
    fn garbage_is_clamped_not_zero() {
        let (c, a) = resolve_ceilings(Some(0), Some(-5));
        assert_eq!(c, MIB);
        assert_eq!(a, MIB);
    }

    #[test]
    fn over_alarm_uses_real_secs_not_capped() {
        // 3 TiB / 24h = 35 MiB/s：超 2h 入账额度但远低于 2 GiB/s 告警线
        assert!(!over_alarm_rate(
            3 * 1024 * MIB * 1024,
            0,
            86_400,
            2 * 1024 * MIB
        ));
        // 2h 内 20 TiB = 2.84 GiB/s ≥ 告警线 ⇒ 记
        assert!(over_alarm_rate(
            20 * 1024 * MIB * 1024,
            0,
            7200,
            2 * 1024 * MIB
        ));
    }

    /// ---- reset 留痕判据（2026-12-24 误报根治）----
    const ACCEPT: i64 = 16 * MIB;

    /// 未被拒绝的正常路径不记。
    #[test]
    fn reset_not_refused_is_not_noted() {
        assert!(!reset_worth_noting(
            false,
            false,
            500 * 1024 * MIB,
            0,
            ACCEPT
        ));
        assert!(!reset_worth_noting(
            false,
            true,
            500 * 1024 * MIB,
            0,
            ACCEPT
        ));
    }

    /// A：读数下降但新值仍很大 ⇒ 真搬基线，必须记。
    #[test]
    fn reset_big_regression_is_noted() {
        // 800 GiB → 500 GiB
        assert!(reset_worth_noting(true, false, 500 * 1024 * MIB, 0, ACCEPT));
    }

    /// B：频次闸拒绝 + 上报近零（客户端读数抖动）⇒ 只钉锚点，不记。
    /// 这是主站 95 条 reset 待办里 83 条的形态。
    #[test]
    fn reset_freq_gate_near_zero_report_is_not_noted() {
        assert!(!reset_worth_noting(true, true, 0, 0, ACCEPT));
        assert!(!reset_worth_noting(true, true, 8 * MIB, 3 * MIB, ACCEPT));
        assert!(!reset_worth_noting(true, true, ACCEPT, 0, ACCEPT));
    }

    /// B 但上报值不小（真想借「重置」吃一大口）⇒ 记。
    #[test]
    fn reset_freq_gate_big_report_is_noted() {
        assert!(reset_worth_noting(true, true, 400 * 1024 * MIB, 0, ACCEPT));
        assert!(reset_worth_noting(true, true, 0, 400 * 1024 * MIB, ACCEPT));
    }
}
