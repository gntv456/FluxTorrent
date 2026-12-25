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

/// reset 留痕判据（纯函数）：`anchor_for` 的非近零回退才记事件。
///
/// **实际行为**：只有下降后仍非近零的读数（如 800 GiB→500 GiB）会落
/// `reset:{torrent}`。频次闸拒绝的都是两侧 ≤ `reset_accept_bytes` 的近零
/// 抖动（qBittorrent 辅种 / recheck 的常态），只钉锚点、本笔按 0 入账，
/// **从不留痕**。不存在“频次闸拒绝但上报值很大”的路径——freq_gate 成立
/// 的前提就是 anchor 已被判为双侧近零。
pub(in crate::jobs) fn reset_worth_noting(
    refused: bool,
    freq_gate: bool,
) -> bool {
    refused && !freq_gate
}

/// speed 留痕的完整纯判据（process_event 与 note 写口共用，避免外层再藏
/// `held>0` 条件）：有旧基线、非 speed_relax、且本笔原始增量折算达告警线。
/// `held` 只表示被哪条入账线钳制，**不参与**是否超告警线的判断。
pub(in crate::jobs) fn should_note_speed(
    had_baseline: bool,
    speed_relax: bool,
    g: &super::GuardOutcome,
) -> bool {
    had_baseline
        && !speed_relax
        && over_alarm_rate(
            g.credit_up + g.held_up,
            g.credit_down + g.held_down,
            g.real_secs,
            g.alarm_bps,
        )
}

/// 告警线缺省值：出厂 `speed_alarm_bps`（2 GiB/s）。与入账钳制线相互独立：
/// 管理员可以把入账线上调而保留较低告警线（0285：只告警不扣量）。
const DEFAULT_ALARM_BPS: i64 = 2_147_483_648;

/// 入账钳制线缺省值：128 MiB/s，千兆级上限的合理上界（见 [`ceilings`] 文档）。
const DEFAULT_CREDIT_BPS: i64 = 134_217_728;

/// 入账钳制线 + 告警线，一次查询读出。
///
/// 入账线：`traffic_credit_max_bps` 优先，回落 `speed_alarm_bps`，都缺省时
/// 128 MiB/s（0285 的回落链，别丢）。
/// 告警线：`speed_alarm_bps`，缺省 2 GiB/s，只做范围 clamp，**不随入账线
/// 抬高**。旧 `held>0` 判据会因倒挂误报；现在按原始速率判，低告警线是合法
/// 的“只告警不扣量”配置，抬高它反而把管理员设置的告警吞掉。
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

/// 两条线的回落/钳制（纯函数，单测覆盖）；彼此独立，不做 max 联动。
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
        .clamp(1_048_576, 1_099_511_627_776);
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

    /// 告警线与入账线独立：入账线上调时，管理员配的低告警线必须保留。
    #[test]
    fn alarm_below_credit_keeps_configured_alarm() {
        let (c, a) = resolve_ceilings(Some(200 * MIB), Some(64 * MIB));
        assert_eq!(a, 64 * MIB);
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

    #[test]
    fn speed_note_ignores_held_when_rate_is_over_alarm() {
        // 5GiB/s 入账线 + 2GiB/s 告警线；3GiB/s 未触发入账扣留（held=0），
        // 但仍高于配置告警线，必须由 should_note_speed 记事件。
        let (credit, alarm) =
            resolve_ceilings(Some(5 * 1024 * MIB), Some(2 * 1024 * MIB));
        assert_eq!((credit, alarm), (5 * 1024 * MIB, 2 * 1024 * MIB));
        let delta = 3 * 1024 * MIB * 3600;
        let g = super::super::GuardOutcome {
            anchor_up: 0,
            anchor_down: 0,
            reset_up: false,
            reset_down: false,
            reset_accepted: false,
            credit_up: delta,
            credit_down: 0,
            held_up: 0,
            held_down: 0,
            real_secs: 3600,
            alarm_bps: alarm,
            had_baseline: true,
            raw_up: delta,
            raw_down: 0,
            phys_down: 0,
            announce_count: 1,
        };
        assert!(should_note_speed(true, false, &g));
        assert!(!should_note_speed(false, false, &g));
        assert!(!should_note_speed(true, true, &g));
    }
}
