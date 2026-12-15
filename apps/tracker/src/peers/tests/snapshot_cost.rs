//! 快照一轮写入对同一 Redis 连接上其它命令的拖延（2026-12-15 三轮复查）。
//!
//! tracker 的 Redis 句柄是 `ConnectionManager`——**单条 TCP 连接**，所有
//! `clone()` 共享底层连接，命令按发起顺序串行。announce 限流的 `INCR` 与
//! 快照写入走同一条连接：快照每发一次往返，排在后面的限流命令就要等它
//! 回来。旧形态每轮只有 1 次往返（一个 42MB 的 SET）；新形态是「每个
//! swarm 一次小往返」——主站 2.3 万个 swarm 就是 2.3 万次。
//!
//! 这是 `#[ignore]` 的基准（需要独占的临时 Redis；CI 不该因耗时变红）：
//! `cargo test -p flux-tracker snapshot_cost -- --ignored --nocapture`
//!
//! 量三件事：① 一轮写完要多久；② 期间同连接上 `PING` 的 p50/p99/max
//! （= 限流命令被拖延的时间）；③ 写快照的同时 announce 的 `upsert` 是否
//! 仍然立刻完成（两步法「不把分片锁带进 IO」的核心保证）。

use super::mk_peer;
use crate::peers::snapshot::SnapshotLoop;
use crate::peers::PeerTable;

/// 主站规模的表：23,000 个 swarm、13 万出头的 peer。
fn main_site_table() -> PeerTable {
    let t = PeerTable::new();
    for s in 0..23_000usize {
        // 每桶 1~11 个 peer：多数小桶 + 少量大桶，接近真实的长尾分布
        let per = 1 + (s * 7919) % 11;
        for i in 0..per {
            let mut p = mk_peer(&format!("{s:040x}"), &format!("{i:040x}"), 0);
            p.user_id = 1 + (i as i64 * 13 + s as i64) % 3000;
            t.upsert(p);
        }
    }
    t
}

fn pct(mut v: Vec<u128>, p: f64) -> u128 {
    v.sort_unstable();
    let idx = ((v.len() as f64 - 1.0) * p) as usize;
    v[idx.min(v.len() - 1)]
}

fn dist(v: &[u128]) -> String {
    format!(
        "p50={}µs p99={}µs max={}µs (n={})",
        pct(v.to_vec(), 0.5),
        pct(v.to_vec(), 0.99),
        pct(v.to_vec(), 1.0),
        v.len()
    )
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore]
async fn snapshot_cost_delays_same_connection_commands() {
    let Ok(url) = std::env::var("TEST_REDIS_URL") else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    // 生产同款装配：2s response_timeout（见 redis_boot.rs）
    let cfg = redis::aio::ConnectionManagerConfig::new()
        .set_response_timeout(std::time::Duration::from_secs(2));
    let c = redis::Client::open(url)
        .unwrap()
        .get_connection_manager_with_config(cfg)
        .await
        .unwrap();

    let t = main_site_table();
    eprintln!("表规模：swarm={} peer={}", t.swarms(), t.len());

    // 基线：不写快照时同连接 PING 的分布（对照）
    let mut base = c.clone();
    let mut base_lat = Vec::new();
    for _ in 0..300 {
        let s = std::time::Instant::now();
        let _: Result<(), _> = redis::cmd("PING").query_async(&mut base).await;
        base_lat.push(s.elapsed().as_micros());
    }
    eprintln!("基线 PING（无快照）  {}", dist(&base_lat));

    // 探针：与快照共享同一条连接，持续 PING 记录往返耗时
    let (stop_tx, stop_rx) = tokio::sync::watch::channel(false);
    let probe = tokio::spawn({
        let mut pc = c.clone();
        async move {
            let mut lat: Vec<u128> = Vec::new();
            while !*stop_rx.borrow() {
                let s = std::time::Instant::now();
                let r: Result<(), _> =
                    redis::cmd("PING").query_async(&mut pc).await;
                lat.push(s.elapsed().as_micros());
                assert!(r.is_ok(), "探针 PING 失败");
                tokio::time::sleep(std::time::Duration::from_millis(2)).await;
            }
            lat
        }
    });

    let mut lp = SnapshotLoop::new();
    let mut wrote = 0usize;
    for round in 1..=3 {
        // 拆段：本轮开头的「清空目标空间」单独计时（它扫的是上上轮留下的
        // 旧桶——量它占一轮的多少）
        let mut cc = c.clone();
        // 全新的 Redis 上第 1 轮之前 cur 还不存在（nil）
        let slot_now: Option<String> = redis::cmd("GET")
            .arg("flux:tsnap:cur")
            .query_async(&mut cc)
            .await
            .unwrap();
        let target = match slot_now.as_deref() {
            Some("a") => "b",
            _ => "a",
        };
        let t_clear = std::time::Instant::now();
        let keys: i64 =
            redis::cmd("DBSIZE").query_async(&mut cc).await.unwrap();
        let mut n_keys = 0usize;
        let mut cursor = 0u64;
        loop {
            let (next, ks): (u64, Vec<String>) = redis::cmd("SCAN")
                .arg(cursor)
                .arg("MATCH")
                .arg(format!("flux:tsnap:{target}:*"))
                .arg("COUNT")
                .arg(500)
                .query_async(&mut cc)
                .await
                .unwrap();
            n_keys += ks.len();
            cursor = next;
            if cursor == 0 {
                break;
            }
        }
        eprintln!(
            "  拆段⓪ 第 {round} 轮前目标空间 {target}：SCAN 全库（{keys} 键）\
             找到 {n_keys} 个桶，耗时 {:?}",
            t_clear.elapsed()
        );
        let s = std::time::Instant::now();
        let n = lp.next_round(&c, &t, 60).await;
        let d = s.elapsed();
        assert_eq!(n, t.len(), "必须整表落盘");
        wrote += n;
        // 注意：`next_round` 的尾巴是「等 2s 宽限 + 清旧空间」，计在这段
        // 耗时里。真实运行两轮间隔 60s，宽限只是让清理晚 2 秒、不占下一轮。
        eprintln!(
            "第 {round} 轮：写 {n} 个 peer / {} 个桶，耗时 {d:?}\
             （含收尾的 2s 宽限 + 清理）",
            t.swarms(),
        );
    }
    let _ = wrote;
    stop_tx.send(true).unwrap();
    let lat = probe.await.unwrap();
    eprintln!("写快照期间 PING     {}", dist(&lat));
    eprintln!(
        "  其中超过 2s（response_timeout，= 限流命令会超时降级）的次数：{}",
        lat.iter().filter(|x| **x > 2_000_000).count()
    );

    // ④ 启动预热（2026-12-15 起在后台跑，端口不等它）——它的时长决定重启后
    // 「内存表还没补齐」的窗口有多长。
    let r = PeerTable::new();
    let s = std::time::Instant::now();
    let n = crate::peers::snapshot::read_snapshot(&c, &r).await;
    let d = s.elapsed();
    eprintln!("启动恢复（分块，批量 pipeline）：读回 {n} 个 peer，耗时 {d:?}",);
    assert_eq!(n, t.len(), "整表恢复");

    // ④b 拆段：SCAN 找键 vs 取桶内容 vs 解析 vs 落表，看时间花在哪。
    // 空间跟真实游标走（三轮后 cur 在 b，不能硬编码）。
    let mut c3 = c.clone();
    let slot: String = redis::cmd("GET")
        .arg("flux:tsnap:cur")
        .query_async(&mut c3)
        .await
        .unwrap();
    let s = std::time::Instant::now();
    let mut keys_all: Vec<String> = Vec::new();
    let mut cursor = 0u64;
    loop {
        let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg(format!("flux:tsnap:{slot}:*"))
            .arg("COUNT")
            .arg(500)
            .query_async(&mut c3)
            .await
            .unwrap();
        keys_all.extend(keys);
        cursor = next;
        if cursor == 0 {
            break;
        }
    }
    eprintln!(
        "  拆段① SCAN 找到 {} 个桶：{:?}（库内总键数见下）",
        keys_all.len(),
        s.elapsed()
    );
    let s = std::time::Instant::now();
    let mut rows: Vec<Vec<String>> = Vec::new();
    for chunk in keys_all.chunks(500) {
        let mut pipe = redis::pipe();
        for k in chunk {
            pipe.hvals(k);
        }
        let part: Vec<Vec<String>> = pipe.query_async(&mut c3).await.unwrap();
        rows.extend(part);
    }
    eprintln!("  拆段② HVALS 取回全部桶内容：{:?}", s.elapsed());
    let s = std::time::Instant::now();
    let parsed: Vec<crate::peers::Peer> = rows
        .iter()
        .flatten()
        .filter_map(|v| serde_json::from_str(v).ok())
        .collect();
    eprintln!(
        "  拆段③ 解析 {} 条 Peer JSON：{:?}",
        parsed.len(),
        s.elapsed()
    );
    let s = std::time::Instant::now();
    let r3 = PeerTable::new();
    let n3 = r3.restore_batch(parsed);
    eprintln!("  拆段④ restore_batch 落表 {n3} 条：{:?}", s.elapsed());
    let dbsize: i64 = redis::cmd("DBSIZE").query_async(&mut c3).await.unwrap();
    eprintln!("  （库内总键数 {dbsize}）");

    // ⑥ 键数副作用（2026-12-15 五轮复查）：分块形态把 Redis 里的键从
    // 「1 个」变成「每个 swarm 一个」。全库 SCAN 的耗时正比于**全库键数**
    // 而不是匹配数——`clear_slot`（每轮两次）和 `read_slot`（每次启动）
    // 都是全库 SCAN。这里在「库里已有 23k 个桶」的状态下再量一次同样的
    // 全库 SCAN，与拆段①（刚写完、同样键数）对照；再做 ⑦ 推到 80 万规模。
    let s = std::time::Instant::now();
    let mut scan_keys = 0usize;
    let mut cursor = 0u64;
    let mut c6 = c.clone();
    loop {
        let (next, keys): (u64, Vec<String>) = redis::cmd("SCAN")
            .arg(cursor)
            .arg("MATCH")
            .arg("flux-nomatch:*")
            .arg("COUNT")
            .arg(1000)
            .query_async(&mut c6)
            .await
            .unwrap();
        scan_keys += keys.len();
        cursor = next;
        if cursor == 0 {
            break;
        }
    }
    eprintln!(
        "  拆段⑥ 全库 SCAN（MATCH 不到任何键，{dbsize} 键）：{:?}（匹配 {scan_keys}）",
        s.elapsed()
    );

    // ⑤ 对照：旧单键形态的同一件事（1 次 GET + 解析一个大 JSON）。
    // 把同一张表序列化成旧格式写进去，再按旧路径读回。
    let legacy: Vec<(String, Vec<crate::peers::Peer>)> = {
        let mut v = Vec::with_capacity(t.swarms());
        for k in t.export_keys() {
            if let Some(s) = t.clone_swarm(&k) {
                v.push((k, s));
            }
        }
        v
    };
    let raw = serde_json::to_string(&legacy).unwrap();
    eprintln!("旧单键形态：{} MB", raw.len() / 1_048_576);
    let mut lc = c.clone();
    let _: Result<(), _> =
        redis::AsyncCommands::set(&mut lc, "flux:tracker:peers", raw.as_str())
            .await;
    let r2 = PeerTable::new();
    let s = std::time::Instant::now();
    let got: Option<String> =
        redis::AsyncCommands::get(&mut lc, "flux:tracker:peers")
            .await
            .unwrap_or(None);
    let snap: Vec<(String, Vec<crate::peers::Peer>)> =
        serde_json::from_str(&got.unwrap()).unwrap();
    let n2 = r2.restore(snap);
    let d2 = s.elapsed();
    eprintln!(
        "启动恢复（旧单键，GET + 解析 + restore）：读回 {n2} 个 peer，耗时 {d2:?}",
    );
    let _: Result<(), _> =
        redis::AsyncCommands::del(&mut lc, "flux:tracker:peers").await;
}
