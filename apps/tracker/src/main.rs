//! FluxTorrent Tracker —— 轻量私有 Tracker（方案 §2.5 自研兜底路线）。
//! 设计（§5.4 announce 链路）：
//!   ① passkey 鉴权：内存缓存（60s TTL）兜底，命中免查 PG，拒绝无效 passkey
//!   ② peer 状态：DashMap 内存表（90s 超时淘汰）
//!   ③ 立即返回 compact 响应（二进制安全），不阻塞计费
//!   ④ 事件 → Redis Stream（XADD），worker 异步消费计费
//! 高频/异常请求防护（announce 路径从 cheap 到 expensive）：
//!   ⓪ ip_bans 封禁：内存缓存（60s 刷新），命中即拒
//!   ⓪' 频率限流：Redis INCR 滑动窗口 —— 每 IP 阈值在 passkey 之前拦截垃圾流量，
//!      每用户阈值在 passkey 之后（Redis 故障 fail-open，不阻断正常 announce）
//!   ①'' agent_rules 黑白名单：内存缓存（60s 刷新），不再逐请求全表扫描
//!   interval / min interval 按 site_settings.announce_interval 下发（BEP3 强制），
//!   告知客户端汇报间隔，从源头抑制客户端高频重发。
//! BEP3 兼容要点：info_hash/peer_id 是任意字节的 percent-encoding ——
//! 绕过 serde Query 反序列化，直接解析原始 query 字节。

//! 按域拆分（300 行门禁）：HTTP announce 链路在 http_track/announce.rs，
//! 助手在 helpers.rs，scrape/metrics/emit 同目录；main 装配留在此。

mod db_pool;
mod http_track;
mod peers;
mod redis_boot;
mod udp;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::RwLock;
use std::time::{Duration, Instant};

use actix_web::{web, App, HttpServer};
use dashmap::DashMap;
use http_track::helpers::{
    GuardCfg, GuardInner, LocalWindows, Metrics, TrackerState,
};
use http_track::*;
use peers::PeerTable;

#[actix_web::main]
async fn main() {
    // 启动失败必须留下字面量：旧写法 `main() -> anyhow::Result<()>` 的 Err 走到
    // 的是 tokio 的静默丢弃，2026-10-10 那次「Redis 不可达 ⇒ 容器 running、
    // 端口不监听、docker logs 零行」就是这么排不出根因的。
    if let Err(e) = run().await {
        eprintln!("flux-tracker 启动失败: {e:#}");
        tracing::error!(error = ?e, "flux-tracker 启动失败");
        std::process::exit(70);
    }
}

async fn run() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info".into()),
        )
        .init();

    let bind =
        std::env::var("TRACKER_BIND").unwrap_or_else(|_| "0.0.0.0:7070".into());
    // 凭据走 env 强制注入（compose 是 ${DB_PASSWORD:?} 硬失败）；代码里不留
    // 任何带口令的缺省连接串——开源可见的缺省口令等于给暴露 5432 的部署发钥匙。
    let db_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "postgres://127.0.0.1:5432/fluxtorrent".into());
    let redis_url = std::env::var("REDIS_URL")
        .unwrap_or_else(|_| "redis://127.0.0.1:6379".into());

    // 池大小与取连接超时在 db_pool.rs（ANN_DB_POOL_MAX / ANN_DB_ACQUIRE_MS，缺省不变）
    let db = db_pool::connect(&db_url).await?;
    // Redis 句柄：两处默认值必须显式覆盖（response_timeout 与重连轴），
    // 装配与理由都在 redis_boot::connect。
    let redis = redis_boot::connect(&redis_url).await?;
    let cfg = GuardCfg {
        // 保种大户口径：interval 1800s 时，每分钟 announce 数 ≈ 挂种数/30。
        // 1800/min 覆盖 5.4 万挂种；超限只是计费延迟（累计量差值口径，不丢），且账号可挂起兜底。
        user_per_min: env_i64("ANN_RATE_USER_PER_MIN", 1800),
        // 每 IP 兜底（兼容量子洞 NAT / 多做种盒 / 单 IP 一鲸鱼+常量用户）；
        // 无凭据垃圾洪水仍被限在 60r/s/IP，分布式洪水属边缘网关/WAF 职责。
        ip_per_min: env_i64("ANN_RATE_IP_PER_MIN", 3600),
        // 全局应急熔断：0=关闭；遭分布式洪水时临时设置（如 120000 = 2000r/s 总闸）
        global_per_min: env_i64("ANN_RATE_GLOBAL_PER_MIN", 0),
        default_interval: env_i64("ANN_INTERVAL_DEFAULT", 1800)
            .clamp(60, 86400),
        // 任务2（0351）：超频临时封禁时长，0 = 关闭（只保留原限流拒绝）
        user_ban_secs: env_i64("ANN_RATE_USER_BAN_SECS", 300).clamp(0, 86400),
    };
    // peer 存活 TTL 基准（审计 10-06 第 4 条）：先按 env 兜底；guard 刷新拿到
    // site_settings.announce_interval 后随动。warm-restore 之前设定，恢复判定
    // 即用正确 TTL。
    peers::set_interval_secs(cfg.default_interval);
    let state = web::Data::new(TrackerState {
        peers: PeerTable::new(),
        redis: redis.clone(),
        db,
        guard: RwLock::new(GuardInner {
            passkeys: HashMap::new(),
            passkey_miss: HashMap::new(),
            ip_bans: HashMap::new(),
            agent_rules: None, // None 使首个请求必然触发首次加载（见 refresh_guard 的 stale 判定）
            announce_interval: cfg.default_interval,
            known_hashes: None, // 同上：首个请求触发全量加载
            refreshed_at: Instant::now(),
        }),
        cfg,
        metrics: Metrics::default(),
        local: LocalWindows {
            inner: DashMap::new(),
        },
        force_refresh: AtomicBool::new(false),
        ver: AtomicI64::new(0),
        // piece 级抽查预算：环境变量覆盖，缺省 8。0 = 关闭。
        piece_probe_budget: std::sync::atomic::AtomicUsize::new(
            std::env::var("FLUX_TRACKER_PIECE_PROBE")
                .ok()
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(8),
        ),
    });

    // peer 快照预热（0101）：重启后从 Redis 恢复未超时 peer，缩短做种列表空窗。
    // 客户端 30min 内重 announce 本就可自愈——恢复失败仅记日志，绝不阻塞启动。
    // 形态（分块 Hash / 旧单键兼容）见 peers::snapshot。
    //
    // 2026-12-15：改为**后台**执行，不再挡在 `HttpServer::bind` 之前。
    // 此前它是同步的 ⇒ 恢复多久、端口就多久不监听 ⇒ 这段时间**所有**
    // announce 被拒连——预热本为缩短空窗，自己却制造了一个更硬的空窗
    // （主站规模实测：分块形态 3.0s，旧单键形态 2.0s）。后台化之后端口立即
    // 监听，恢复期间的 announce 照常服务；与恢复的并发是安全的——
    // `PeerTable::restore_one` 不覆盖已在表的记录（见 table_persist.rs）。
    //
    // ⚠ 外部模式（FLUX_TRACKER_PEER_STORE=redis）**不做预热**：那个模式下
    // 没有快照循环，`flux:tsnap:*` / 旧单键只可能是切到外部模式之前的
    // 陈旧残留。而内存表在外部模式下并非空壳——`left_of` 用它做
    // leecher↔seeder 跃迁判定（gate.rs，决定是否豁免事件合并窗）。灌进
    // 一份陈旧表会让「切模式前在做种、现在在下载」的 peer 被误判成跃迁，
    // 本该被合并掉的 announce 被直接放行。此前的预热块没有这个守卫。
    let warm = actix_web::rt::spawn({
        let st = state.clone();
        async move {
            let t0 = std::time::Instant::now();
            let n = if peers::external::external_enabled() {
                0
            } else {
                peers::snapshot::read_snapshot(&st.redis, &st.peers).await
            };
            if n > 0 {
                tracing::info!(
                    n,
                    elapsed_ms = t0.elapsed().as_millis() as u64,
                    "peer table warm-restored from redis"
                );
            }
            n
        }
    });

    // 全量 peer GC（ZT81 2026-10-02）：原实现只挂在 /metrics 处理器里，而该端点
    // 在 ANN_METRICS_TOKEN 未设时恒 404（默认未设）→ 全量 GC 从未执行，配合
    // 「空桶只在 event=stopped 才移除」形成永久驻留的幽灵 swarm。迁到独立 60s
    // 后台 tick，不再依赖监控抓取是否配置。单桶惰性 GC 仍是热路径的第一道防线。
    {
        let st = state.clone();
        actix_web::rt::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_secs(60));
            tick.set_missed_tick_behavior(
                tokio::time::MissedTickBehavior::Skip,
            );
            loop {
                tick.tick().await;
                st.peers.gc_all();
            }
        });
    }

    // peer 快照周期落盘：tracker 是 SPOF，快照让重启从「全量重建」变「增量补齐」。
    // 0225 G30-B12：外置模式（FLUX_TRACKER_PEER_STORE=redis）下停用——peer 权威
    // 已在 Redis Hash，再写一份快照是纯浪费。
    // 间隔可调（2026-11-08）：大站可设 300s。分块形态（2026-12-14，见
    // peers::snapshot）下写放大已与全表大小解耦（逐桶写、峰值 = 单桶），
    // 周期长短只影响崩溃后丢多少增量（客户端一个 interval 内重 announce 自愈）。
    if !peers::external::external_enabled() {
        let snapshot_secs =
            env_i64("FLUX_TRACKER_SNAPSHOT_SECS", 60).clamp(10, 3600) as u64;
        tracing::info!(snapshot_secs, "peer snapshot loop started");
        let st = state.clone();
        actix_web::rt::spawn(async move {
            // 第一轮必须等预热恢复读完：`interval` 的首个 tick 立即触发，此时
            // 表几乎是空的——不等的话第一轮会写一份近空快照、把 `cur` 切走，
            // 本轮末尾的清理就会删掉恢复**正在读**的那批桶 ⇒ 恢复出一份残缺
            // 的表（做种数显示错误，直到客户端重新 announce）。
            if let Err(e) = warm.await {
                tracing::warn!(?e, "peer 预热恢复任务异常退出（不影响服务）");
            }
            let mut tick =
                tokio::time::interval(Duration::from_secs(snapshot_secs));
            // 一轮 = 写入 + 宽限 2s + 清旧空间。周期配到下限 10s 且表很大时，
            // 一轮可能贴着周期走；Burst 语义会立刻补跑积压的 tick，变成背靠背
            // 连写。Skip：慢了就跳过，不补。
            tick.set_missed_tick_behavior(
                tokio::time::MissedTickBehavior::Skip,
            );
            // 清旧空间是「本轮的尾巴」，在 next_round 返回前同步做完（不靠
            // 后台任务——见 snapshot/round.rs 的模块注释），时序恒为
            // 「切 cur → 宽限 → 清理完成 → 下一轮开始」。
            let mut loop_ = peers::snapshot::SnapshotLoop::new();
            loop {
                tick.tick().await;
                let n =
                    loop_.next_round(&st.redis, &st.peers, snapshot_secs).await;
                if n > 0 {
                    tracing::debug!(n, "peer snapshot written");
                }
            }
        });
    } else {
        // 外部模式不写快照，没人需要等它；任务照常在后台跑完。
        drop(warm);
    }

    // 管理端变更通知轮询：flux:guard:ver 每 3s 一查（单 GET，可忽略的开销）。
    // API 侧在 ip_bans/agent_rules/挂起/passkey 变更后 INCR 该键 → 立即刷新缓存+清 passkey。
    {
        let st = state.clone();
        actix_web::rt::spawn(async move {
            use redis::AsyncCommands;
            let mut conn = st.redis.clone();
            let mut tick = tokio::time::interval(Duration::from_secs(3));
            loop {
                tick.tick().await;
                if let Ok(Some(v)) =
                    conn.get::<_, Option<i64>>("flux:guard:ver").await
                {
                    let last = st.ver.swap(v, Ordering::Relaxed);
                    if last != v {
                        st.force_refresh.store(true, Ordering::Relaxed);
                        let mut g = st.guard_write();
                        g.passkeys.clear();
                        g.passkey_miss.clear();
                    }
                }
            }
        });
    }

    // tracker 不订阅 flux:cfg:ver：术语/模块开关不在 tracker 进程内缓存（它只
    // 读 ip_bans/agent_rules/passkey 小表，走上方 guard:ver），保持单一通道不重复。

    // connectable 抽样（0071 P1-9，防假保种）：每 5min 抽 peer 做探测
    // （任务体在 peers/probe_loop.rs，300 行门禁拆分）。三层链：
    // BT 握手+bitfield（全量采样）→ piece SHA-1 抽查（随机抽人）→ 写回
    // peer 表随 announce 流入 snatches.connectable。纯探测不阻断响应。
    // 0309 开源威胁模型：探测时机抖动 + 抽查随机化，随站私有可调。
    {
        peers::probe_loop::spawn(state.clone());
    }

    // UDP tracker（BEP15）：TRACKER_UDP_BIND 未设置（空）则不启用；
    // 默认 6969。与 HTTP announce 共享 state（peer 表/限流/事件流）。
    let udp_bind = std::env::var("TRACKER_UDP_BIND")
        .unwrap_or_else(|_| "0.0.0.0:6969".into());
    if !udp_bind.is_empty() {
        let udp = std::sync::Arc::new(udp::UdpTracker::new(state.clone()));
        let ub = udp_bind.clone();
        actix_web::rt::spawn(async move {
            if let Err(e) = udp.run(&ub).await {
                tracing::error!(%e, %ub, "UDP tracker exited");
            }
        });
    }

    tracing::info!(
        "flux-tracker listening on {bind}（防护：每用户 {}/min，每 IP {}/min，interval {}s）",
        state.cfg.user_per_min,
        state.cfg.ip_per_min,
        state.cfg.default_interval
    );
    HttpServer::new(move || {
        App::new()
            .app_data(state.clone())
            .service(announce)
            .service(scrape)
            .service(metrics)
    })
    .bind(&bind)?
    .run()
    .await?;
    Ok(())
}
