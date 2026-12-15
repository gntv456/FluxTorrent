//! announce 主消费 + process_event 计费。
//! 从 jobs.rs 按域拆分。
//!
//! 0225 G30-B2：全局游标 XRANGE → 消费者组 XREADGROUP（组内投递唯一，
//! 多 worker 真分摊）；失败语义不变——不 ACK 留 PEL 重试，连续 6 次进
//! DLQ 后 ACK；旧游标兼容迁移见 group.rs::ensure_group。
//!
//! 2026-12-14：单批条目的处理（spawn/join/累积/ACK）收拢到 announce_batch.rs；
//! 本文件只留编排——拉取循环、遗孤回收、裁剪、点刷。

use super::announce_batch::{self, BatchAcc};
use super::group::{self, ANNOUNCE_GROUP};
use sqlx::PgPool;

/// 单实例内 announce 事件的并发处理上限。
///
/// ⚠️ 必须有界（2026-11-06 实测事故）：旧写法把本轮 5,000 条事件
/// **一次性全部 spawn**，5,000 个任务同时向 32 条池的连接池要连接，
/// 排队时间超过 sqlx 默认 30s acquire timeout ⇒ 批量报
/// "pool timed out while waiting for an open connection" ⇒ 事件不 ACK
/// 留在 PEL ⇒ 下一轮重投再失败，活锁：lag 不降、pending 不消。
/// 事件本身幂等（announce_seen 键），有界并发只是把排队从**连接池**
/// 挪到**信号量**——池永远拿得到连接，等待不会超时。
///
/// ⚠️ 上限 12 而非 16（2026-11-06 第二次事故）：3 个消费实例 × 16 = 48 个
/// 在途事务把 PG 顶到 336% CPU，PG 容器（限额 1 GB）的 cgroup 被 OOM
/// killer 打断——一个 postgres 后端被杀 ⇒ PG 进入恢复 ⇒ 全站短暂拒连。
/// 单后端的 work_mem（4 MB/排序节点）+ 共享内存映射 × 并发数才是吃满
/// cgroup 的真凶。限额已抬到 2 GB（compose 已改），并发取 12 × 3 = 36：
/// 实测每事件约 10~15 次 DB 往返，吞吐 ~5,000 条/分（生产 ~4,300 条/分），
/// 12 能把消费拉到 ~7,500 条/分，积压回追有余量。
pub(crate) const ANNOUNCE_CONCURRENCY: usize = 12;

/// 单次 tick 花在拉取-处理循环上的时间预算。
///
/// 消费循环改为「拉满即续拉」（见 [`consume_announce`]）后必须有上限：
/// `run_all` 的 tick 分支里本函数是**同步 await** 的，同一个分支后面还
/// 排着 consume_agent_blocks / consume_xreport / reg_60s / bank_daily_gate。
/// 不设预算，只要流的入流速率 ≥ 单实例处理速率，本函数就永不返回，
/// 这些同分支任务全部饿死（同族事故见 run.rs 的 P1-C 注释）。
/// 60s 周期取 20s：留 40s 给同分支其余任务，且留出多实例错峰的余量。
///
/// ⚠ 预算只在**批次之间**检查（`should_continue` 的 `over_budget`）：
/// 到点时正在处理的那一批照常处理完。所以单 tick 最坏耗时 = 20s +
/// 一整批（5000 条 × 并发 12）。它**不是**吞吐上限——稳态入流（80 万 peer
/// ≈ 12,900 条/分，三实例分摊 ≈ 4,300 条/实例/tick）拉不满一批，循环在
/// 「本批不满」处就退出，根本走不到预算判断；预算只在**积压回追**时生效，
/// 决定的是「一个 tick 最多追多少」，不是「每分钟最多消费多少」。
const DRAIN_BUDGET: std::time::Duration = std::time::Duration::from_secs(20);

/// 消费 announce 事件流（§5.4 链路 ④-⑦）：Redis Stream → 计费流水 + snatches。
/// 事件为 JSON 文本，字段 user/hash/up/down/event/left。
pub async fn consume_announce(
    db: &PgPool,
    redis: &mut redis::aio::ConnectionManager,
) -> anyhow::Result<u64> {
    // 保种时长累计容忍窗 = 2 × announce_interval（与 tracker 下发口径一致，站点设定缺省 1800）。
    // 客户端按 interval 汇报，相邻两次做种 announce 的时间差即真实做种时长；
    // 超窗（离线/故障）不计，防挂机伪造做种时长。
    let announce_interval: i64 = sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings WHERE name = 'announce_interval'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .map(|v| v.clamp(60, 86400))
    .unwrap_or(1800);
    let seed_cap = (announce_interval * 2).clamp(3600, 172_800);

    let consumer = group::consumer_name();
    let mut acc = BatchAcc::default();
    let sem = announce_batch::new_semaphore();
    let deadline = tokio::time::Instant::now() + DRAIN_BUDGET;

    // 新消息（2026-11-06：改为**有界并发**）。原写法逐条 await，每条事件
    // 一个 DB 事务约 30ms ⇒ 单实例吞吐被锁在 ~2,000 条/分；迁站后全站
    // 13 万活跃 peer 的稳态生产约 4,400 条/分 ⇒ 事件无限积压（lag 一度
    // 13 万），做种数与流量计费全面滞后。每条事件独立事务、幂等键
    // announce_seen 防重入，天然可并发；并发度由信号量封顶（见
    // ANNOUNCE_CONCURRENCY），不靠连接池去隐式限流。
    //
    // 2026-12-14：拉满即续拉。此前每 tick 只 `read_group` 一批（≤ batch）
    // 就返回，积压超过一批时余下的要等下一个 tick——按 60s/批排空。
    // 13 万 peer 稳态（~2,100 条/分）拉不满，无感；但 80 万 peer 量级
    // （~12,900 条/分）下一次 10 分钟停机积压 129,000 条 = 26 批，
    // 旧写法要 26 分钟才排空，期间做种数展示滞后。现同一 tick 内连拉，
    // 受 DRAIN_BUDGET 约束。一批不满 = 流已排空，立即退出，不空转。
    // 续拉/停止的判据只有一个出口（announce_batch::should_continue，带单测）。
    let mut rounds = 0u32;
    loop {
        let entries =
            group::read_group(redis, &ANNOUNCE_GROUP, &consumer).await;
        let got = entries.len();
        if got == 0 {
            break;
        }
        announce_batch::process_batch(
            db, redis, entries, seed_cap, &sem, &mut acc,
        )
        .await;
        rounds += 1;
        let over_budget = tokio::time::Instant::now() >= deadline;
        if !announce_batch::should_continue(
            got,
            ANNOUNCE_GROUP.batch,
            over_budget,
        ) {
            break;
        }
    }
    if rounds > 1 {
        tracing::info!(rounds, applied = acc.applied, "announce 积压多批连拉");
    }
    // 回收遗孤 pending（worker 崩溃自愈）：空闲 > 120s
    //
    // ⚠️ 必须并发处理（2026-11-06 实测）：旧写法是**逐条串行** await。
    // 每次容器重启都会给消费者组沉积一批陈旧 PEL（每次 5,000 条量级），
    // 串行处理 5,000 条 × 每次 ~50ms = **单 tick 4 分钟** ⇒ 读事件的
    // 频率被压到 1,000 条/分，低于生产速率 ⇒ 积压永远消不掉。
    // 现与主批次共用同一个信号量（有界并发），单 tick 回到秒级。
    //
    // ⚠ 回收批同样受 DRAIN_BUDGET 约束（2026-12-14 复查补）：判据与理由见
    // announce_batch::should_reclaim。
    if announce_batch::should_reclaim(tokio::time::Instant::now() >= deadline) {
        let reclaimed =
            group::reclaim_stale(redis, &ANNOUNCE_GROUP, &consumer, 360_000)
                .await;
        if !reclaimed.is_empty() {
            // 空 payload 在旧实现里是静默跳过（不 ACK、不进死信）——那条永远
            // 留在 PEL 里被反复回收。现与主批次同口径：进死信并 ACK。
            announce_batch::process_batch(
                db, redis, reclaimed, seed_cap, &sem, &mut acc,
            )
            .await;
        }
    }
    // 返回值 = 本次调用 ACK 的总条数（含遗孤回收批）。日志字段 applied 取的是
    // 拉取循环结束时的值（只含新事件），两者口径不同，面板看返回值。
    let applied = acc.applied;
    // XTRIM：以「最旧未确认条目」为界裁，无 pending 才按长度裁（旧写法盲裁
    // 长度，worker 落后时未投递的事件会被削掉）。详见 group::trim_safe。
    group::trim_safe(redis, &ANNOUNCE_GROUP).await;

    // 幂等键表清理（0285）：全局闸 + 10 分钟节流，判据与实测依据见
    // announce_batch::purge_seen_if_due。
    announce_batch::purge_seen_if_due(db).await;

    // P0-1：快照点刷——仅本次有事件的用户/种子（权威在流水，快照仅展示）。
    // 多批连拉时 touched 跨批累积，这里只刷一次（不是每批一次）。
    // 用户侧的并发语义（多实例互斥、抢不到锁即让出）见 flush_user_snapshots。
    super::announce_flush::flush_user_snapshots(db, &acc.touched_users).await?;
    // 点刷挪后台 + 5 分钟节流 + 节流落空暂存集收口：见 announce_flush.rs。
    super::announce_flush::flush_touched_torrents(
        db,
        redis,
        &acc.touched_torrents,
    )
    .await;
    Ok(applied)
}

#[derive(serde::Deserialize)]
pub(crate) struct AnnounceEvent {
    pub(crate) user: i64,
    pub(crate) hash: String,
    pub(crate) up: i64,
    pub(crate) down: i64,
    #[serde(default)]
    pub(crate) event: String,
    #[serde(default)]
    pub(crate) left: i64,
    /// announce 来源 IP（0071 反作弊：账号 IP 跳变/多 IP 分析）
    #[serde(default)]
    pub(crate) ip: String,
    /// 上报监听端口（2026-10-07 保种组审计 P0-2）：0=客户端未开监听，
    /// 「幽灵做种」判定基础（port=0 不可能提供上传，不得按在种累计）。
    /// 旧事件缺省 0：升级窗口内的旧客户端按保守口径不计在种（真实客户端
    /// 必带端口，缺省 0 影响面≈零）。
    #[serde(default)]
    pub(crate) port: u16,
    /// tracker 主动回连抽样结果（0071）：-1=未测（缺省/旧事件） 0=不可达 1=可达
    #[serde(default)]
    pub(crate) conn: Option<i16>,
    /// tracker 收到 announce 的时点（RFC3339）。促销按「事件时点」而非「消费时点」裁决：
    /// 事件积压（DLQ 重试/worker 停机）时避免免费窗口结束后按原价补计费。
    #[serde(default)]
    pub(crate) ts: Option<chrono::DateTime<chrono::Utc>>,
    /// BT 客户端 UA（0098 下载列表「客户端」列）；截断 200
    #[serde(default)]
    pub(crate) agent: String,
}
