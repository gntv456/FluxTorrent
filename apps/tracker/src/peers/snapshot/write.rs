//! 快照的**写入侧**：一轮怎么写、写到哪里、怎么清空目标空间
//! （2026-12-15 自 snapshot.rs 拆出，守 300 行门禁）。
//!
//! 「谁来驱动一轮、落点怎么定、上一轮的收尾什么时候做」在 `round.rs`；
//! 键名常量、`clear_slot`、启动时怎么读在父模块。

use redis::AsyncCommands;

use super::{
    clear_slot, slot_key, PeerTable, SnapshotOutcome, CUR_KEY, SNAP_TTL_SECS,
};

/// 桶与 `cur` 共用的保留时长。`period_secs` = 快照循环周期。两者取
/// **同一个值** `max(SNAP_TTL, 2 × period)`，两个理由缺一不可：
///   ① 周期配得比 30 分钟长时，`cur` 若在两轮之间过期，恢复方就失去了
///      「只读完整空间」的保证（每轮都从空开始、永远写同一个空间，而恢复
///      方可能正好读到它）；
///   ② 两者必须同时过期。若 `cur` 比桶活得久（旧写法桶固定 1800、`cur`
///      随周期走），快照循环一旦停摆（tracker 回滚成只写旧单键的版本 /
///      进程假死 / 周期配到 1800 以上），桶先没、`cur` 还在 ⇒ 读方
///      （API 详情页）走分块分支拿到空桶、报 `available=true`——把「数据
///      已经陈旧到过期」伪装成「当前没人」。对齐后 `cur` 不晚于桶消失，
///      读方回落旧单键 ⇒ 也没有 ⇒ 如实报 `available=false`。
///
/// 周期最长 3600s ⇒ 上限 7200s；`as i64` 恒不溢出。
fn snap_ttl(period_secs: u64) -> u64 {
    SNAP_TTL_SECS.max(period_secs.saturating_mul(2))
}

/// 写入攒批的粒度：一批攒到这么多 peer 就发。按 peer 数而不是桶数封顶，
/// 限制的是「批内同时持有的克隆」这份内存——2,000 个 peer ≈ 0.5MB，
/// 而主站均值 6 peer/桶 ⇒ 一批约 350 个桶、23k 桶 ≈ 66 次往返。
const WRITE_BATCH_PEERS: usize = 2_000;

/// 一条 peer 在快照里的落盘开销（字节），用于写入前的**内存预估**。
///
/// 实测（redis:7-alpine，真实 Peer JSON 形状、每桶 6 peer）：单个 Hash
/// 桶 2,608B ⇒ 434B/peer，含 Redis 的 dict/hashtable 开销。这里取 480
/// 作为上界（桶越小、每 peer 摊到的键开销越大：每桶 1 peer 时 ≈ 620B，
/// 但那种分布在真实站点不存在——主站 p50=4 / 均值 6）。宁可早拒绝
/// 也不让 Redis 贴着上限运行。
const PEER_BYTES: u64 = 480;

/// 写入前给**同库其它用途**留出的余量，按 `maxmemory` 的比例取。
/// 快照与计费事件流（`flux:announce`）、限流键、合并窗键共用一个
/// `maxmemory`，而 `noeviction` 下打满后**所有写命令**一律被拒——包括
/// 事件流的 `XADD` 与限流的 `INCR`。主站实测流积压时 `used_memory` 从
/// 50MB 涨到 139MB（≈ 512MB 的 12%），取 1/8 再向上取整。
///
/// 按比例而不是固定字节：固定 64MB 在任何上限 < 64MB 的实例上会让闸
/// **永久拒绝**（2MB 的测试实例、小内存的 Redis 都中招）。
const HEADROOM_RATIO: u64 = 8;

/// 本轮快照装不装得下（纯函数，便于单测边界）。
///
/// 双空间交替意味着切 `cur` 之前**新旧两份完整快照共存**：新空间写满时
/// 旧空间还在（它是读者眼中的成品，切走后 2s 宽限才清）。所以峰值 =
/// `used（含旧份）+ 新份`，不是单份。实测单份 ≈ peer 数 × 434B：
/// 13.8 万 peer ⇒ 60MB（两份 120MB）；40 万 ⇒ 168MB（两份 336MB）；
/// **80 万 ⇒ 335MB（两份 670MB，超过 compose 的 `maxmemory 512mb`）**。
///
/// 不做这道闸的后果（五轮复查在 2MB noeviction 实例上实测）：目标空间
/// 写到一半被拒 ⇒ `failed > 0` ⇒ 永不切 `cur`；更糟的是那时 Redis 已被
/// 快照塞满，**同库的 `XADD` / `INCR` / 甚至 `SET cur` 也一起被拒**
/// ——影响面是全站 announce 限流降级 + 计费事件丢失，不只是面板陈旧。
///
/// 装不下就**整轮不写**：保留上一份完整快照（它带 TTL，会如实过期成
/// `available=false`），打一条 WARN（带估算与阈值，每轮一次），把内存
/// 留给事件流。`used` / `max` 任一读不到按「装得下」处理——那说明
/// Redis 没配 `maxmemory`（无上限）或 `INFO` 被禁，闸不该替人做决定。
pub(crate) fn fits(
    used: Option<u64>,
    max: Option<u64>,
    peers: usize,
) -> Option<bool> {
    let (used, max) = (used?, max?);
    // `maxmemory:0` = Redis 没配上限（INFO 原样报 0）：不替人做决定
    if max == 0 {
        return None;
    }
    // 空表永远放行：空快照合法，切换后旧份 2s 内就被清掉——它反而是
    // **回收**内存的那一轮，拒绝它等于让旧份一直占着。
    if peers == 0 {
        return Some(true);
    }
    let need = peers as u64 * PEER_BYTES + max / HEADROOM_RATIO;
    Some(used + need <= max)
}

/// 攒批里的一个待写桶：`(Redis 键, [(peer_id, Peer JSON)], peer 数)`。
/// 第三个分量是失败计数用——整批被拒时按它把 peer 数记到 `failed`。
type PendingBucket = (String, Vec<(String, String)>, usize);

/// 把攒好的一批桶发出去（每桶 `HSET` + `EXPIRE`）。返回本批失败的
/// peer 数：整条 pipeline 任一命令被拒即全部计失败（见 `write_snapshot`）。
/// 调用后 `batch` 被清空，克隆随之释放。
async fn flush_batch(
    c: &mut redis::aio::ConnectionManager,
    batch: &mut Vec<PendingBucket>,
    ttl: u64,
) -> usize {
    let peers_in_batch: usize = batch.iter().map(|b| b.2).sum();
    let mut pipe = redis::pipe();
    for (key, fields, _) in batch.iter() {
        pipe.hset_multiple(key, fields).ignore();
        pipe.expire(key, ttl as i64).ignore();
    }
    batch.clear();
    if pipe.query_async::<()>(&mut *c).await.is_err() {
        peers_in_batch
    } else {
        0
    }
}

/// 读 Redis 的 `used_memory` / `maxmemory`（字节）。任一解析不出返回 `None`。
async fn memory_budget(
    c: &mut redis::aio::ConnectionManager,
) -> (Option<u64>, Option<u64>) {
    let info: String =
        match redis::cmd("INFO").arg("memory").query_async(c).await {
            Ok(s) => s,
            Err(e) => {
                tracing::debug!(%e, "读 INFO memory 失败，跳过内存预估");
                return (None, None);
            }
        };
    let pick = |name: &str| -> Option<u64> {
        info.lines().find_map(|ln| {
            let (k, v) = ln.split_once(':')?;
            (k == name).then(|| v.trim().parse().ok()).flatten()
        })
    };
    (pick("used_memory"), pick("maxmemory"))
}

/// 写一轮分块快照。Redis 不可用时返回 `written = 0`（只记日志，快照失败
/// 绝不影响服务——客户端一个 interval 内重 announce 即自愈）。
///
/// 三道门依次是：读 `cur` 定落点（读失败即放弃）→ 内存预估（装不下即
/// 放弃，见 [`fits`]）→ 实际写入（[`write_slot`]）。
pub(crate) async fn write_snapshot(
    redis: &redis::aio::ConnectionManager,
    peers: &PeerTable,
    period_secs: u64,
) -> SnapshotOutcome {
    let ttl = snap_ttl(period_secs);
    let mut c = redis.clone();
    let read = c
        .get::<_, Option<String>>(CUR_KEY)
        .await
        .map_err(|e| tracing::warn!(%e, "peer 快照读 cur 失败，本轮跳过"));
    let Some(plan) = super::plan_round(read) else {
        return SnapshotOutcome::aborted();
    };
    // 内存预估（见 [`fits`]）：装不下就整轮不写——既保住上一份完整快照，
    // 更保住同库的计费事件流与限流键不被快照挤到 OOM。
    let (used, max) = memory_budget(&mut c).await;
    if fits(used, max, peers.len()) == Some(false) {
        tracing::warn!(
            used_mb = used.map(|v| v / 1_048_576),
            max_mb = max.map(|v| v / 1_048_576),
            need_mb = (peers.len() as u64 * PEER_BYTES) / 1_048_576,
            peers = peers.len(),
            "peer 快照装不下（双空间共存峰值超 maxmemory），本轮跳过；\
             请调大 Redis maxmemory 或缩短 peer TTL"
        );
        return SnapshotOutcome::aborted();
    }
    write_slot(&mut c, peers, plan, ttl).await
}

/// 预估放行后的实际写入：清目标空间 → 攒批写 → 全部成功才切 `cur`。
///
/// 与 [`write_snapshot`] 分开，是为了让测试能直接走到「预估放行、写入
/// 途中才被拒」这条路径（闸放行后 Redis 被别的东西挤满——流积压突增
/// 就是这个形态）。生产代码只经 `write_snapshot` 进来。
pub(super) async fn write_slot(
    c: &mut redis::aio::ConnectionManager,
    peers: &PeerTable,
    plan: super::RoundPlan,
    ttl: u64,
) -> SnapshotOutcome {
    let target = plan.target;
    if let Err(e) = clear_slot(c, target).await {
        tracing::warn!(%e, slot = target, "peer 快照清空目标空间失败");
        return SnapshotOutcome::aborted();
    }
    let mut total = 0usize;
    let mut failed = 0usize;
    // 两步法（见 table_persist.rs 模块注释）：先一次性收集键（迭代器在
    // `export_keys` 返回前销毁，不把分片读锁带出来），再逐键克隆单个桶后
    // 立刻放锁。所以下面的 Redis 往返全部在锁外。不能写成
    // `for b in peers.swarms.iter() { …await… }`：dashmap 迭代器在进入分片到
    // 离开分片期间持有读锁，await 落在里面会让该分片上的 announce 写入成片
    // 阻塞——Redis 一慢（AOF 重写/抖动）announce 就跟着卡。
    //
    // 失败判定：pipeline 里的命令都 `.ignore()`，但 redis-rs 的
    // `make_pipeline_results` 先 `extract_error_vec` 再过滤被忽略项——任何
    // 一条命令被 Redis 拒（含 noeviction 下的 OOM）整个 `query_async` 即
    // 返回 Err ⇒ 该批全部计入 failed ⇒ 下面不切 cur。
    //
    // 攒批（2026-12-15）：逐桶一条 pipeline = 每桶一次往返，主站 23k 桶
    // 实测一轮 4~6s（release），时间几乎全在等 RTT。按 peer 数攒批后
    // 往返次数降到几十次，一轮 ≈ 0.5s。批的粒度由 [`WRITE_BATCH_PEERS`]
    // 按**内存**封顶：批内同时持有各桶的克隆，峰值 = 一批而不是全表
    // （302 peer 的最大真实桶单独也放得下）。代价是失败只能记到批
    // （`written` 仅用于日志；「失败就不切 cur」的语义不变）。
    let mut batch: Vec<PendingBucket> = Vec::new();
    let mut batch_peers = 0usize;
    for info_hash in peers.export_keys() {
        // 键在收集之后被移除（空桶回收 / stopped）：本轮跳过，不是失败
        let Some(swarm) = peers.clone_swarm(&info_hash) else {
            continue;
        };
        // 空桶同样跳过：`HSET` 至少要一个 field，空列表会被服务端拒
        // （`wrong number of arguments for 'hmset'`，真连 Redis 实测）——
        // 整条 pipeline 返回 Err。不计入 failed 是对的（没丢数据），但那
        // 是一次注定失败的往返，且「不出错」全靠服务端拒绝这个巧合。
        if swarm.is_empty() {
            continue;
        }
        // 序列化失败的 peer **不写**并计入 failed（而不是写一个空串）：
        // 空串会作为 field 的 value 落库，读取方的 `from_str` 丢掉它看似
        // 无害，但运维脚本会在 `json.loads("")` 上整体崩溃；更要紧的是
        // 「写入成功」会让下面的「失败就不切 cur」对它失效——数据已经
        // 坏了却照常切换。`Peer` 目前全是 String/整数/时间，实际不会失败；
        // 这一条是给「将来加了可能失败的字段」留的闸。
        let mut fields: Vec<(String, String)> = Vec::with_capacity(swarm.len());
        for p in &swarm {
            match serde_json::to_string(p) {
                Ok(v) => fields.push((p.key.peer_id.clone(), v)),
                Err(e) => {
                    tracing::warn!(
                        %e,
                        peer = %p.key.peer_id,
                        "peer 序列化失败，本条不落盘"
                    );
                    failed += 1;
                }
            }
        }
        total += swarm.len();
        if fields.is_empty() {
            // 这桶的 peer 全部序列化失败：没有任何可写的，HSET 空列表会
            // 被服务端拒（见上），跳过；failed 已经记过。
            continue;
        }
        let n = fields.len();
        batch_peers += n;
        batch.push((slot_key(target, &info_hash), fields, n));
        if batch_peers < WRITE_BATCH_PEERS {
            continue;
        }
        failed += flush_batch(c, &mut batch, ttl).await;
        batch_peers = 0;
    }
    if !batch.is_empty() {
        failed += flush_batch(c, &mut batch, ttl).await;
    }
    if failed > 0 {
        tracing::warn!(failed, total, "peer 快照部分写入失败");
    }
    let mut out = SnapshotOutcome {
        written: total - failed,
        cleanup: None,
    };
    // 只有整轮无失败才切换 cur：留一次失败让下一轮重写同一空间即可，
    // 半批快照永远不该被恢复方看到。
    //
    // 空表（total == 0）也要切：表空是合法状态（重启后恢复失败 / 全部超时）。
    // 不切的话 cur 继续指向上一轮，而那一轮的桶带 TTL 会陆续过期——恢复方与
    // 详情页读到的是越来越残缺的旧数据，且 `available=true` 掩盖了「现在
    // 其实没人」。
    if failed == 0 {
        let mut pipe = redis::pipe();
        pipe.set(CUR_KEY, target).ignore();
        pipe.expire(CUR_KEY, ttl as i64).ignore();
        if let Err(e) = pipe.query_async::<()>(c).await {
            tracing::warn!(%e, "peer 快照切换空间失败（数据已写，下轮重写同空间）");
            return out;
        }
        // 切走后旧空间要清（否则稳态两份）。这里只报出「哪个空间被切走」，
        // 清理由循环在本轮内、宽限期之后同步做——见 round.rs 模块注释
        // （不能用后台任务：actix runtime 里 `tokio::spawn` 不被驱动）。
        out.cleanup = plan.old;
    }
    out
}
