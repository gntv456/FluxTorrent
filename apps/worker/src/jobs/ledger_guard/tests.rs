//! `ledger_guard` 的锚点判定单测（纯函数，无需 DB）。
//!
//! 拆出来只为一件事：**判据的否定式分支必须自带反例**。批一那个「正常单调
//! 增量也被吞成 0」的缺陷就是没有反例钉着，带着全绿的验收探针上线的。

use super::*;

const GIB: i64 = 1024 * 1024 * 1024;

fn a(up: i64, down: i64) -> (i64, i64) {
    (up, down)
}

/// 情形①：正常单调上报必须真的产生增量。
/// 这条就是 2026-10-08 五轮全站入账停摆的回归钉——批一的判据把这条
/// 落进了「钉死锚点」分支，raw 恒 0，而当时的验收探针只断言「谎报者被拒」，
/// 拒与不记账在同一个断言里长得一模一样（假通过）。
#[test]
fn monotonic_reading_advances_anchor() {
    let got = anchor_for(GIB, GIB / 2, Some(a(0, 0)), RESET_ACCEPT);
    assert_eq!((got.up, got.down), a(GIB, GIB / 2));
    assert!(!got.refused && !got.reset_up && !got.reset_down);
    // 增量 = 新锚点 − 旧锚点
    assert_eq!((got.up - 0).max(0), GIB);
}

#[test]
fn anchor_never_moves_back_without_near_zero() {
    // 800 GiB → 500 GiB：读数很大却变小 ⇒ 搬基线，锚点钉死
    let got = anchor_for(500 * GIB, 0, Some(a(800 * GIB, 0)), RESET_ACCEPT);
    assert!(got.refused);
    assert_eq!((got.up, got.down), a(800 * GIB, 0));
    // 钉死后本笔增量恒 0，等真实计数器重新超过旧锚点才继续入账
    assert_eq!((got.up - 800 * GIB).max(0), 0);
}

/// 六轮审计 P0-1 的攻击剧本回归钉：报 1 MiB「重置」+ 120s 后报增量，
/// 在 1 GiB 口径下每个循环可再铸 ≤ 速率钳 × 时窗的量（实测复现）。
/// 收紧到 16 MiB 后，16 MiB ~ 1 GiB 之间的「重置」一律 refused。
#[test]
fn one_gib_reset_is_no_longer_near_zero() {
    // 六轮实测用的正是 1 MiB——真实重启（从 0 起算）合法，但攻击者也用
    // 它反复重置；频次窗（ledger_guard 侧 24h 一次）负责限制真近零的
    // 重复使用，本测试钉住「中等幅度（16MiB~1GiB）的下降直接拒」。
    let got =
        anchor_for(64 * 1024 * 1024, 0, Some(a(500 * GIB, 0)), RESET_ACCEPT);
    assert!(got.refused, "64 MiB 的「重置」不是重启，是搬基线");
    assert_eq!((got.up, got.down), a(500 * GIB, 0), "锚点钉死旧值");
}

/// 只归零一侧、另一侧读数仍很大 = 搬基线攻击的最小动作（真实客户端
/// 重启时 up/down 计数器一起归零）⇒ refused。
/// 这是六轮跑红的那个输入——当时它暴露的正是「单侧重置语义未定义」。
#[test]
fn one_sided_reset_with_large_other_side_is_refused() {
    // up 归零但 down 只降到 5 GiB（远超 16 MiB）：另一侧没有跟着近零重启
    let got =
        anchor_for(0, 5 * GIB, Some(a(500 * GIB, 20 * GIB)), RESET_ACCEPT);
    assert!(got.refused, "一侧归零另一侧仍很大，不是真实重启的画像");
    assert_eq!((got.up, got.down), a(500 * GIB, 20 * GIB));
}

#[test]
fn near_zero_reset_is_accepted_and_lowers_anchor() {
    // 客户端重启：两侧读数同时回到近零 ⇒ 认可，且标记 reset_* 让 GREATEST 让路
    let got = anchor_for(
        12 * 1024,
        8 * 1024,
        Some(a(500 * GIB, 20 * GIB)),
        RESET_ACCEPT,
    );
    assert!(!got.refused);
    assert_eq!((got.up, got.down), a(12 * 1024, 8 * 1024));
    assert!(got.reset_up, "up 侧发生了近零重置，必须允许锚点下调");
    assert!(got.reset_down, "down 侧也同时归零，两侧都要让路");
    // 本笔增量按 0（新读数比旧锚点小），下一次从新低锚点起算
    assert_eq!((got.up - 500 * GIB).max(0), 0);
    // 纯做种侧的合法形态：up 归零、down 恒 0（从未下降）⇒ 认可
    // （down 侧「没降」不构成否决条件——攻击面是「降了却不近零」）
    let up_only = anchor_for(12 * 1024, 0, Some(a(500 * GIB, 0)), RESET_ACCEPT);
    assert!(!up_only.refused && up_only.reset_up);
    assert!(!up_only.reset_down, "down 侧没降就不标记");
}

#[test]
fn first_reading_only_establishes_baseline() {
    // 无基线时谈不上「回退」；调用方另按 raw=0 处理（首报只立基线）
    let got = anchor_for(9000 * GIB, 7000 * GIB, None, RESET_ACCEPT);
    assert!(!got.refused && !got.reset_up && !got.reset_down);
    assert_eq!((got.up, got.down), a(9000 * GIB, 7000 * GIB));
}

#[test]
fn reset_accept_boundary_is_inclusive() {
    let at = anchor_for(RESET_ACCEPT, 0, Some(a(50 * GIB, 0)), RESET_ACCEPT);
    assert!(!at.refused && at.reset_up, "= 16 MiB 算近零，认可");
    let over =
        anchor_for(RESET_ACCEPT + 1, 0, Some(a(50 * GIB, 0)), RESET_ACCEPT);
    assert!(over.refused, "16 MiB + 1 不算近零，钉死");
}

/// 连续剧本：正常 → 重启 → 重启后继续做种。整条链必须始终能记账，
/// 这是「真用户不被误杀」的最低要求。
#[test]
fn reboot_then_resume_keeps_accruing() {
    let mut last = a(0, 0);
    let mut total = 0;
    // 第一轮：客户端累计 10 GiB
    let g = anchor_for(10 * GIB, 0, Some(last), RESET_ACCEPT);
    total += (g.up - last.0).max(0);
    last = (g.up, g.down);
    assert_eq!(total, 10 * GIB);
    // 重启：读数回到 8 MiB（近零）⇒ 认可并下调锚点
    let g = anchor_for(8 * 1024 * 1024, 0, Some(last), RESET_ACCEPT);
    assert!(g.reset_up);
    total += (g.up - last.0).max(0);
    last = (g.up, g.down);
    assert_eq!(total, 10 * GIB, "重启本笔不计，等后续读数");
    // 重启后又上传 3 GiB ⇒ 从新低锚点起算，正常入账
    let g = anchor_for(3 * GIB, 0, Some(last), RESET_ACCEPT);
    assert!(!g.refused && !g.reset_up);
    total += (g.up - last.0).max(0);
    assert_eq!(total, 13 * GIB - 8 * 1024 * 1024, "追平后照常入账");
}

/// reset 留痕只跟可达的 anchor 结论走：真回退记，频次闸覆盖→不记。
/// 旧测试喂的“freq_gate=true 且上报值很大”前提不成立（频次闸只在双侧
/// 近零的 accepted reset 上触发），已删除；这里从 anchor_for 的实际形态取。
#[test]
fn reset_note_follows_reachable_anchor_outcomes_only() {
    // 800 GiB→500 GiB，anchor_for 直接 refused，freq 分支不会参与。
    let big = anchor_for(500 * GIB, 0, Some(a(800 * GIB, 0)), RESET_ACCEPT);
    assert!(big.refused && !big.reset_up);
    assert!(reset_worth_noting(big.refused, false));

    // 800 GiB→8 MiB/3 MiB：双侧近零 ⇒ accepted_anchor 带 reset 标记；
    // 若 reset_last_at 在 24h 窗口内，ledger_guard 的频次闸才会成立。
    let near = anchor_for(
        8 * 1024 * 1024,
        3 * 1024 * 1024,
        Some(a(800 * GIB, 0)),
        RESET_ACCEPT,
    );
    let freq_gate = near.reset_up || near.reset_down;
    assert!(freq_gate && !near.refused);
    // 频次闸命中后 ledger_guard 把 anchor 改写为 refused，但 freq_gate=true；
    // 这就是生产中唯一的“频次闸 refused”输入，必须静默。
    assert!(!reset_worth_noting(true, freq_gate));
    assert!(!reset_worth_noting(near.refused, freq_gate));
}

/// ---- 留痕判据 over_alarm_rate（2026-12-23 speed 误报根治）----
///
/// 背景：旧写法「入账钳制 held>0 即记 speed」。入账额度 = credit_ceiling ×
/// min(间隔, secs_cap)，secs_cap = 2×interval；主站 interval=3600 ⇒ 额度只有
/// 2h。24h 汇报一次的高带宽用户每笔都超额度 ⇒ 每笔被记超速（站长本人
/// 9 颗种全中，折算速率却只有 0.6 MB/s）。

/// 站长案：24h 间隔的稀疏汇报，增量折算后远低于告警线 ⇒ 不记。
/// （旧写法下 2h 额度 = 128 MiB/s × 7200s = 921 GiB，24h 内传 3 TiB 会超额度
/// 被钳制扣留 ⇒ 被记超速；但 3 TiB / 24h = 35.6 MB/s，根本不是超速。）
#[test]
fn sparse_high_bandwidth_announce_is_not_over_alarm() {
    let alarm = 2 * GIB; // speed_alarm_bps = 2 GiB/s
    assert!(!over_alarm_rate(3 * 1024 * GIB, 0, 86_400, alarm));
    // 贴着告警线下方：172_000 GiB / 86400s = 1.98 GiB/s < 2 ⇒ 不记
    assert!(!over_alarm_rate(172_000 * GIB, 0, 86_400, alarm));
}

/// 真超告警线必须记：2h 内报 5 TiB ⇒ 711 MiB/s < 2 GiB/s 不记；
/// 2h 内报 20 TiB ⇒ 2.84 GiB/s ≥ 告警线 ⇒ 记；下载侧同样适用。
#[test]
fn truly_over_alarm_is_flagged() {
    let alarm = 2 * GIB;
    assert!(!over_alarm_rate(5 * 1024 * GIB, 0, 7200, alarm));
    assert!(over_alarm_rate(20 * 1024 * GIB, 0, 7200, alarm));
    assert!(over_alarm_rate(0, 20 * 1024 * GIB, 7200, alarm));
}

/// 边界：折算速率恰好等于告警线 ⇒ 记（≥）。
#[test]
fn exactly_at_alarm_is_flagged() {
    let alarm = 2 * GIB;
    assert!(over_alarm_rate(2 * GIB * 3600, 0, 3600, alarm));
}

/// 防溢出与负值：TiB 级增量 × 10^6 秒级间隔，u128 不溢出；负增量不记。
#[test]
fn no_overflow_and_negative_is_not_flagged() {
    let alarm = 2 * GIB;
    // i64 上界 / 4 在 1s 内 ⇒ 折算 2.3e18 B/s 远超告警线 ⇒ 该记（且不溢出）
    assert!(over_alarm_rate(i64::MAX / 4, 0, 1, alarm));
    // 负增量不记
    assert!(!over_alarm_rate(-5 * GIB, 0, 86_400, alarm));
    // 极长间隔 × 极大告警线不溢出（u128）：1.1e12 × 1e6 = 1.1e18 < 2.3e18 ⇒ 仍判超，
    // 若用 i64 乘法这里早已溢出成负数而误判「不超」
    assert!(over_alarm_rate(
        i64::MAX / 4,
        0,
        1_000_000,
        1_099_511_627_776
    ));
}
