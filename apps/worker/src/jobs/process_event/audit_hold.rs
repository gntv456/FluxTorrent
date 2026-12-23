//! 计账扣量留痕（从 process_event.rs 拆出，同受 300 行门禁约束）。
//!
//! 三条留痕同为 `cheat_events` 的 upsert 聚合，只差 agent 前缀与 reason，
//! 集中在此可保证「reason 必须是固定文案」这条约束不被写歪——reason 是去重
//! 键的一部分，内嵌每次都变的数值会让 ON CONFLICT 恒不命中 → hits 聚合失效、
//! 行无限膨胀，管理端前 200 条可被「每次超一点」的攻击冲掉（告警稀释）。
//!
//! 留痕 24h 去重（2026-11-15 误伤纠偏）：这三类都由**计账钳制**伴生——
//! 客户端只要持续超速率/持续无佐证，每次 announce 都会命中一次，旧写法
//! 每 30 分钟 hits+1（实测高带宽盒子与卡死锚点各刷出上千 hits）。统一加
//! `DO UPDATE … WHERE last_seen < now()-'24h'` 闸：同 (user,torrent) 一天
//! 只记一笔，证据按天积累、钳制本身照常每笔生效，只杀信箱洪水。

use crate::jobs::announce_main::AnnounceEvent;

/// 速率留痕入口（2026-12-23 误报根治）：只有**折算速率 ≥ 告警线**
/// （`speed_alarm_bps`，已随入账线同一次查询读进 `GuardOutcome`）才记
/// `speed:{torrent}`。
///
/// 入账钳制线（`traffic_credit_max_bps × secs_cap`）是防「沉默铸币」的
/// **入账**防线，被它扣留一截是防线正常工作——24h 汇报一次的高带宽用户
/// 每笔都会超 2h 额度，旧写法「held>0 即记」把他整批记成超速（主站 236 条
/// speed 事件流水反推最高 128 MB/s，无一到 2 GiB/s 告警线）。钳制照常生效，
/// 这里只收紧留痕口径。本函数不再查 site_settings。
pub(super) async fn note_speed_if_over_alarm<'c>(
    exec: impl sqlx::Executor<'c, Database = sqlx::Postgres>,
    ev: &AnnounceEvent,
    torrent_id: i64,
    g: &super::super::ledger_guard::GuardOutcome,
) {
    // 本笔真实增量 = 守卫认可的入账量 + 被扣留量（倍率前、佐证削减前）
    if super::super::ledger_guard::over_alarm_rate(
        g.credit_up + g.held_up,
        g.credit_down + g.held_down,
        g.real_secs,
        g.alarm_bps,
    ) {
        note_speed(exec, ev, torrent_id, g.held_up, g.held_down).await;
    }
}

/// 自报上传量超出 leecher 交叉佐证上限：超出部分不入账，记 `corr:{torrent}`。
pub(super) async fn note_corr<'c>(
    exec: impl sqlx::Executor<'c, Database = sqlx::Postgres>,
    ev: &AnnounceEvent,
    torrent_id: i64,
    corr_held: i64,
) {
    let _ = sqlx::query(
        "INSERT INTO cheat_events (user_id, agent, peer_ip, reason) \
         VALUES ($1, $2, $3, \
           'uncorroborated_upload（自报上传量超出 leecher 佐证上限，超出部分未入账）') \
         ON CONFLICT (user_id, agent, reason) DO UPDATE \
           SET hits = cheat_events.hits + 1, last_seen = now() \
         WHERE cheat_events.last_seen < now() - interval '24 hours' \
           AND cheat_events.false_positive IS NOT TRUE",
    )
    .bind(ev.user)
    .bind(format!("corr:{torrent_id}"))
    .bind(&ev.ip)
    .execute(exec)
    .await;
    tracing::warn!(
        user = ev.user,
        torrent = torrent_id,
        corr_held,
        "自报上传超出交叉佐证上限，超出部分未入账"
    );
}

/// 增量超物理速率上限：超出部分不入账，记 `speed:{torrent}`（管理组复核后
/// 可用补量接口发还，明细走 tracing）。
pub(super) async fn note_speed<'c>(
    exec: impl sqlx::Executor<'c, Database = sqlx::Postgres>,
    ev: &AnnounceEvent,
    torrent_id: i64,
    held_up: i64,
    held_down: i64,
) {
    let _ = sqlx::query(
        "INSERT INTO cheat_events (user_id, agent, peer_ip, reason) \
         VALUES ($1, $2, $3, $4) \
         ON CONFLICT (user_id, agent, reason) DO UPDATE \
           SET hits = cheat_events.hits + 1, last_seen = now() \
         WHERE cheat_events.last_seen < now() - interval '24 hours' \
           AND cheat_events.false_positive IS NOT TRUE",
    )
    .bind(ev.user)
    .bind(format!("speed:{torrent_id}"))
    .bind(&ev.ip)
    .bind("over_ceiling（增量超物理速率上限，超出部分未入账）")
    .execute(exec)
    .await;
    tracing::warn!(
        user = ev.user,
        torrent = torrent_id,
        held_up,
        held_down,
        "增量超物理速率上限，超出部分未入账"
    );
}

/// 幽灵做种画像留痕（判据本体在 `seeding_gate::verdict`，这里只管落账）。
///
/// `reason` 文案必须与历史行**逐字一致**：它是
/// `ON CONFLICT (user_id, agent, reason)` 去重键的一部分，改一个字就会把
/// 既有 hits 计数器劈成两段。所以这里用常量拼接，而不是 `\` 续行——
/// 续行会被 rustfmt 归一成带空格的单行，那正是一次「没人同意的改名」。
/// 变化的数值（自报读数）只进 tracing，不进 reason。
const GHOST_PREFIX: &str = "ghost_seed（声称数据完整但从未下载，疑似幽灵做种";
const GHOST_SUFFIX: &str = "；跨种/二传用户可申诉）";

pub(super) async fn note_ghost<'c>(
    exec: impl sqlx::Executor<'c, Database = sqlx::Postgres>,
    ev: &AnnounceEvent,
    raw_down: i64,
    raw_up: i64,
) {
    // reason 必须是**固定文案**（本文件头注释的纪律）：变化的读数（自报
    // 上/下载字节）只进 tracing——拼进 reason 会让 ON CONFLICT 恒不命中，
    // hits 聚合与 L1/L2 累进处置在这条最高危画像上整体失效。
    // false_positive 豁免（2026-11-18）：跨种/二传用户被站方批量定性 fp
    // 后，判据仍会永远命中（数据来自外站是他们的常态），713 人 × 每 24h
    // 一笔持续刷 hits/last_seen——已定性误报的行不再累计，新（user,torrent）
    // 组合仍正常留痕。
    let _ = sqlx::query(
        "INSERT INTO cheat_events (user_id, agent, peer_ip, reason) \
         VALUES ($1, $2, $3, $4) \
         ON CONFLICT (user_id, agent, reason) DO UPDATE \
           SET hits = cheat_events.hits + 1, last_seen = now() \
         WHERE cheat_events.last_seen < now() - interval '24 hours' \
           AND cheat_events.false_positive IS NOT TRUE",
    )
    .bind(ev.user)
    .bind(format!("ghost:{}", &ev.hash[..8.min(ev.hash.len())]))
    .bind(&ev.ip)
    .bind(format!("{GHOST_PREFIX}{GHOST_SUFFIX}"))
    .execute(exec)
    .await;
    // 2026-12-04 巡检降噪：日志级 warn→info。与 collusion 同理——这是
    // 「只记录不处罚」的画像留痕，cheat_events 已是权威台账（fp 豁免/
    // hits 聚合都在表侧），单日 ~90 条重复刷 runtime_logs WARN 面板。
    tracing::info!(
        user = ev.user,
        hash = %ev.hash,
        raw_down,
        raw_up,
        "幽灵做种画像（判据见 seeding_gate::verdict）"
    );
}
