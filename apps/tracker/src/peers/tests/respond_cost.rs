//! `respond` 的单次成本随 swarm 规模的变化（2026-12-14 复查补）。
//!
//! 背景：容量评估里「tracker 侧线性外推可信」的前提是单次 announce 的成本
//! 不随总 peer 数增长——它只随**请求所在 swarm** 的 peer 数增长。主站实测
//! swarm 规模分布（snatches.seeding 按 torrent 聚合）：p50 = 4、p99 = 40、
//! p99.9 = 88、max = 302。
//!
//! 这是 `#[ignore]` 的基准（CI 不该因耗时断言变红；需要时
//! `cargo test -p flux-tracker respond_cost -- --ignored --nocapture`），
//! 钉两件事：① 同规模的 swarm 放进大表后成本不变（成本 ∝ 本 swarm，
//! 与全表无关）；② 最大真实 swarm（302）的单次成本在 1ms 内——这是
//! 容量结论的硬支撑。

use crate::peers::{Peer, PeerKey, PeerTable};

fn mk(ih: &str, idx: usize, user: i64) -> Peer {
    let mut p = Peer {
        key: PeerKey {
            info_hash: ih.into(),
            peer_id: format!("{idx:040x}"),
        },
        v4: None,
        v6: None,
        uploaded: 0,
        downloaded: 0,
        left: 0,
        last_seen: chrono::Utc::now(),
        user_id: user,
        connectable: -1,
    };
    p.set_endpoint("10.0.0.1", 6881);
    p
}

fn fill(t: &PeerTable, ih: &str, per: usize, salt: usize) {
    for i in 0..per {
        // 977 个账号轮转：同 swarm 内账号尽量不重复，让去重计数付出真实成本
        t.upsert(mk(ih, i, 1 + (i as i64 * 7 + salt as i64) % 977));
    }
}

/// 取 `iters` 次里的最小值（基准用最小值：它最接近纯算法成本）。
/// `expect` = 该 swarm 的 peer 数（用来核对列表长度 = min(50, peer 数)）。
fn best(
    t: &PeerTable,
    ih: &str,
    expect: usize,
    iters: u32,
) -> std::time::Duration {
    (0..iters)
        .map(|_| {
            let s = std::time::Instant::now();
            let v = t.respond(ih, 50, 0);
            let d = s.elapsed();
            assert!(v.seeders > 0);
            assert_eq!(v.snap.v4.len(), expect.min(50));
            d
        })
        .min()
        .unwrap()
}

#[test]
#[ignore]
fn respond_cost_scales_with_swarm_not_with_table() {
    let points = [(4usize, "p50"), (40, "p99"), (302, "max")];
    let iters = 3000;

    // 小表：16 个 swarm，全表只有几百个 peer
    let small = PeerTable::new();
    for (per, _) in points {
        fill(&small, &format!("{per:040x}"), per, 0);
    }
    // 大表：20,000 个普通 swarm（×4 peer ≈ 8 万，主站量级）+ 同样三个热 swarm
    let big = PeerTable::new();
    for s in 0..20_000usize {
        fill(&big, &format!("{s:040x}",), 4, s);
    }
    for (per, _) in points {
        fill(&big, &format!("{per:040x}"), per, 0);
    }

    eprintln!("swarm规模 | 小表(16 swarm) | 大表(8万 peer)");
    let mut big_cost = Vec::new();
    for (per, label) in points {
        let ih = format!("{per:040x}");
        let a = best(&small, &ih, per, iters);
        let b = best(&big, &ih, per, iters);
        eprintln!("{label:>4} {per:>4} | {a:>14?} | {b:>14?}");
        big_cost.push(b);
        // ① 同规模 swarm 在大表里不得明显变慢（容忍 5 倍或 20µs，取宽者）
        let tolerance = a.as_nanos().max(20_000) * 5;
        assert!(
            b.as_nanos() <= tolerance,
            "{label}：同规模 swarm 放进大表后变慢 {a:?} → {b:?}（成本不应随全表规模增长）"
        );
    }
    // ② 最大真实 swarm 的单次成本 < 1ms
    assert!(
        big_cost[2].as_micros() < 1000,
        "302 peer 的 swarm 单次 respond 超过 1ms：{:?}",
        big_cost[2]
    );
}
