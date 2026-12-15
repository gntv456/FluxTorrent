//! `respond` 与合并前实现的差分测试（2026-12-14）。
//!
//! endpoints.rs 里的等价性用例拿 `count_seeders` / `snapshot` 当对照——
//! 但合并后它们本身就委托给 `respond`，等于自己和自己比。这里把
//! **合并前的三个方法原样抄下来**当基准（HEAD 0564dee4 的
//! table_query.rs），用确定性伪随机生成大量 peer 组合逐一比对。
//!
//! 取桶内 peer 用 `clone_swarm()`（快照导出用的同一接口）：基准只读，
//! 不需要为了测试给 `PeerTable` 加遍历器。

use super::mk_peer;
use super::model::Endpoint;
use crate::peers::{
    peer_id_bytes, CompactPeer, CompactPeer6, Peer, PeerTable, Snapshot,
};

/// 与 `table::MAX_PEERS_RESPONSE` 同值。那个常量在私有模块里，不为测试
/// 放宽可见性——数值变化时下面 `respond_caps_list_at_50` 会先红。
const MAX_PEERS_RESPONSE: usize = 50;

// ── 基准：逐字取自合并前实现，不要改动 ──────────────────────────────

/// 旧 `count_seeders` / `count_leechers`（`seeders` 选择哪一个）。
fn old_count(peers: &[Peer], seeders: bool) -> usize {
    let mut seen = std::collections::HashSet::new();
    peers
        .iter()
        .filter(|p| p.is_seeder() == seeders && p.has_listening())
        .filter(|p| seen.insert(p.user_id))
        .count()
}

/// 旧 `snapshot`。
fn old_snapshot(peers: &[Peer], numwant: usize, self_user: i64) -> Snapshot {
    let limit = numwant.min(MAX_PEERS_RESPONSE);
    let mut snap = Snapshot::default();
    for p in peers {
        if snap.v4.len() + snap.v6.len() >= limit {
            break;
        }
        if p.user_id == self_user {
            continue;
        }
        let peer_id = peer_id_bytes(&p.key.peer_id);
        for ep in p.endpoints() {
            if snap.v4.len() + snap.v6.len() >= limit {
                break;
            }
            if ep.port == 0 {
                continue;
            }
            if let Ok(v6) = ep.ip.parse::<std::net::Ipv6Addr>() {
                snap.v6.push(CompactPeer6 {
                    ip: v6.octets(),
                    port: ep.port,
                });
            } else if let Ok(v4) = ep.ip.parse::<std::net::Ipv4Addr>() {
                snap.v4.push(CompactPeer {
                    ip: v4.octets(),
                    port: ep.port,
                    peer_id,
                });
            }
        }
    }
    snap
}

// ── 生成器 ───────────────────────────────────────────────────────────

/// xorshift64*：确定性，失败可复现。
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

/// 造一个「形状随机」的 peer：做种/下载、账号 1..=6、端点 0~2 个
/// （含 port=0 与 v6）。`MAX_PEERS_PER_USER`=10，账号只取 6 个以便
/// 触发同账号多 peer 的去重路径。
fn rand_peer(rng: &mut Rng, ih: &str, idx: usize) -> Peer {
    let left = if rng.below(3) == 0 {
        1 + rng.below(1 << 20) as i64
    } else {
        0
    };
    let mut p = mk_peer(ih, &format!("{idx:04x}"), left);
    p.user_id = 1 + rng.below(6) as i64;
    p.v4 = None;
    p.v6 = None;
    match rng.below(5) {
        0 => {} // 无端点：不可连接
        1 => {
            p.v4 = Some(Endpoint {
                ip: format!(
                    "10.{}.{}.{}",
                    rng.below(4),
                    rng.below(4),
                    rng.below(250) + 1
                ),
                port: 0,
            });
        }
        2 => {
            p.v6 = Some(Endpoint {
                ip: format!("2001:db8::{:x}", rng.below(250) + 1),
                port: 6881,
            });
        }
        3 => {
            p.set_endpoint(
                &format!(
                    "10.{}.{}.{}",
                    rng.below(4),
                    rng.below(4),
                    rng.below(250) + 1
                ),
                6881,
            );
        }
        _ => {
            p.set_endpoint(
                &format!(
                    "10.{}.{}.{}",
                    rng.below(4),
                    rng.below(4),
                    rng.below(250) + 1
                ),
                6881,
            );
            p.set_endpoint(
                &format!("2001:db8::{:x}", rng.below(250) + 1),
                6881,
            );
        }
    }
    p
}

/// 桶内 peer 的迭代顺序（HashMap）会随进程变化，所以比对的是
/// **多重集**而非序列；列表的上限截断对顺序敏感，故基准与新实现
/// 必须对**同一张表**（同一迭代顺序）取数。
fn bag(snap: &Snapshot) -> (Vec<[u8; 6]>, Vec<[u8; 18]>) {
    let mut v4: Vec<[u8; 6]> = snap
        .v4
        .iter()
        .map(|p| {
            let mut a = [0u8; 6];
            a[..4].copy_from_slice(&p.ip);
            a[4..].copy_from_slice(&p.port.to_be_bytes());
            a
        })
        .collect();
    let mut v6: Vec<[u8; 18]> = snap
        .v6
        .iter()
        .map(|p| {
            let mut a = [0u8; 18];
            a[..16].copy_from_slice(&p.ip);
            a[16..].copy_from_slice(&p.port.to_be_bytes());
            a
        })
        .collect();
    v4.sort_unstable();
    v6.sort_unstable();
    (v4, v6)
}

#[test]
fn respond_matches_pre_merge_implementation_on_random_tables() {
    let mut rng = Rng(0x9E3779B97F4A7C15);
    let mut cases = 0usize;
    let mut list_truncated_cases = 0usize;

    for round in 0..400 {
        let t = PeerTable::new();
        let n = 1 + rng.below(24) as usize;
        for i in 0..n {
            t.upsert(rand_peer(&mut rng, "abc", i));
        }
        // 同一张表、同一迭代顺序下取桶内全量（基准输入）：clone_swarm 克隆
        // 的是原 HashMap 的 values()，顺序与 respond 遍历它时一致。
        let peers: Vec<Peer> = t.clone_swarm("abc").expect("表里应有 abc 桶");
        assert_eq!(peers.len(), t.len(), "导出必须覆盖整桶");

        for numwant in [0usize, 1, 3, 7, 50, 500] {
            for self_user in [0i64, 1, 3, 6, 99] {
                let v = t.respond("abc", numwant, self_user);
                let ctx = format!(
                    "round={round} n={n} numwant={numwant} self={self_user}"
                );
                // `respond` 会先 GC。基准是对上面取好的切片跑的，没有 GC：
                // 若 GC 真的移掉了 peer，两侧输入就已分叉，下面的比对失去
                // 意义。生成器的 peer 全是「刚 announce」，GC 必须一个不动——
                // 把这条隐含前提钉成断言，`mk_peer` 的缺省 last_seen 一变就红。
                assert_eq!(t.len(), peers.len(), "GC 不得改动基准输入 {ctx}");
                let o_seed = old_count(&peers, true);
                let o_leech = old_count(&peers, false);
                let o_snap = old_snapshot(&peers, numwant, self_user);

                assert_eq!(v.seeders, o_seed, "seeders {ctx}");
                assert_eq!(v.leechers, o_leech, "leechers {ctx}");
                let (a4, a6) = bag(&v.snap);
                let (b4, b6) = bag(&o_snap);
                assert_eq!(a4, b4, "v4 列表 {ctx}");
                assert_eq!(a6, b6, "v6 列表 {ctx}");
                cases += 1;
                if v.snap.v4.len() + v.snap.v6.len()
                    == numwant.min(MAX_PEERS_RESPONSE)
                    && numwant > 0
                    && (v.snap.v4.len() + v.snap.v6.len()) < peers.len()
                {
                    list_truncated_cases += 1;
                }
            }
        }
    }
    // 守卫测试自身：如果一轮都没触到「列表被截断」，等价性在最容易出错的
    // 分支上就没被验证过。总用例数也钉住，防止生成器退化成空转。
    assert_eq!(cases, 400 * 6 * 5, "差分用例总数");
    assert!(
        list_truncated_cases > 200,
        "截断分支覆盖不足：{list_truncated_cases}"
    );
}

/// 钉住列表硬上限 50：客户端要 500 个也只给 50。本文件的
/// `MAX_PEERS_RESPONSE` 是本地副本，产品侧改了数值这条会先红。
#[test]
fn respond_caps_list_at_50() {
    let t = PeerTable::new();
    for i in 0..120usize {
        let mut p = mk_peer("abc", &format!("{i:04x}"), 0);
        p.user_id = 1 + (i as i64 % 40); // 40 个账号，远多于上限
        p.set_endpoint("10.0.0.1", 6881);
        t.upsert(p);
    }
    assert_eq!(t.len(), 120, "前置：桶里确有 120 个 peer");
    let v = t.respond("abc", 500, 0);
    assert_eq!(v.snap.v4.len() + v.snap.v6.len(), 50);
    // 计数不受上限影响：40 个账号每个只计一次
    assert_eq!(v.seeders, 40);
}
