//! Peer 表的读取侧（snapshot / counts / 探测候选 / 佐证目标解析）。
//!
//! 从 table.rs 拆出（300 行门禁）。作为 `peers::table` 的子模块，可直接读
//! 父模块的私有 `swarms` 与 `gc_swarm`，无需为此放宽可见性。
//!
//! 2026-12-14 读路径合并：announce 响应原先走 `count_seeders` →
//! `count_leechers` → `snapshot` 三个公开方法，各自 `gc_swarm`（各拿一次
//! 桶写锁做 retain）再各遍历一遍全桶 = 3 次 GC + 3 遍。现统一到
//! [`PeerTable::respond`]：一次 GC、一次读锁、一遍遍历同时产出计数与
//! 列表。三个旧方法保留为薄委托但**只给测试用**（挂了 `cfg(test)`）：
//! 产品侧 scrape 走 [`PeerTable::counts`]，announce / UDP 走 `respond`。

use super::PeerTable;
use super::{CompactPeer, CompactPeer6, Snapshot, MAX_PEERS_RESPONSE};

/// 一次遍历得到的「计数 + 可下发列表」。计数对**全桶**做 user 去重，
/// 不受 `numwant` 截断影响；列表只收请求者账号之外、有监听端点的 peer。
#[derive(Default)]
pub struct SwarmView {
    pub seeders: usize,
    pub leechers: usize,
    pub snap: Snapshot,
}

impl PeerTable {
    /// 一次 GC + 一遍遍历，同时得到 `(seeders, leechers, peer 列表)`。
    ///
    /// 计数口径（审计 10-06 / P2-6）：port=0 不可连接不计；同一账号在
    /// 同一 swarm 内 seeder / leecher 各只计一次（peer_id 客户端自报，
    /// 不去重可被灌成倍数）。列表口径与旧 `snapshot` 逐条一致：
    /// `self_user` 的 peer 一条不下发；`numwant=0` 合法（列表空、计数照常）；
    /// 上限 `min(numwant, MAX_PEERS_RESPONSE)`。
    pub fn respond(
        &self,
        info_hash: &str,
        numwant: usize,
        self_user: i64,
    ) -> SwarmView {
        self.gc_swarm(info_hash);
        // ZT81：允许 numwant=0（客户端明确不要 peer 列表时不返回）
        let limit = numwant.min(MAX_PEERS_RESPONSE);
        let mut v = SwarmView::default();
        let mut seen_seed = std::collections::HashSet::new();
        let mut seen_leech = std::collections::HashSet::new();
        let Some(s) = self.swarms.get(info_hash) else {
            return v;
        };
        for p in s.peers.values() {
            if p.has_listening() {
                // 全桶去重计数：列表取满后仍要继续数
                if p.is_seeder() {
                    if seen_seed.insert(p.user_id) {
                        v.seeders += 1;
                    }
                } else if seen_leech.insert(p.user_id) {
                    v.leechers += 1;
                }
            }
            if v.snap.v4.len() + v.snap.v6.len() >= limit {
                continue;
            }
            if p.user_id == self_user {
                continue;
            }
            // ZT81：port=0 的 peer 不可连接，不下发给其他客户端。
            // 两族各自下发（BEP 7）：v6 对端不再因为「这台客户端最后一次
            // announce 是 v4」而被塞一个不可达地址。
            let peer_id = crate::peers::peer_id_bytes(&p.key.peer_id);
            for ep in p.endpoints() {
                if v.snap.v4.len() + v.snap.v6.len() >= limit {
                    break;
                }
                // 其余非法字符串（历史脏数据）丢弃
                if ep.port == 0 {
                    continue;
                }
                if let Ok(v6) = ep.ip.parse::<std::net::Ipv6Addr>() {
                    v.snap.v6.push(CompactPeer6 {
                        ip: v6.octets(),
                        port: ep.port,
                    });
                } else if let Ok(v4) = ep.ip.parse::<std::net::Ipv4Addr>() {
                    v.snap.v4.push(CompactPeer {
                        ip: v4.octets(),
                        port: ep.port,
                        peer_id,
                    });
                }
            }
        }
        v
    }

    /// 取一份可下发的 peer 列表（[`respond`] 的列表部分）。
    /// `self_user` = 请求者账号：同账号的 peer **一条都不下发**
    /// （UNIT3D/Ocelot 口径——自己的 peer 自己早就知道，发回去既无信息量，
    /// 又把「同一账号有几个 peer_id、各自 ip:port」这类可被用来对撞顶号/
    /// 影子 peer 的内部结构暴露给客户端）。传 0 表示不排除（真实 user_id
    /// 恒 >= 1，单测里用它保留「全量可见」语义）。
    ///
    /// 2026-12-14 起仅测试使用（announce / UDP 走 `respond`）：产品代码
    /// 零调用，不挂 `cfg(test)` 就是一条 dead_code。
    #[cfg(test)]
    pub fn snapshot(
        &self,
        info_hash: &str,
        numwant: usize,
        self_user: i64,
    ) -> Snapshot {
        self.respond(info_hash, numwant, self_user).snap
    }

    // 计数与 snapshot 同口径（审计 10-06）：port=0 不可连接，旧实现计数仍含 → 虚高。
    //
    // P2-6（2026-10-07）：再按 user_id 去重——peer_id 客户端自报，同一账号
    // 可用多个随机 peer_id 在同一 swarm 里注册多条记录，把实时 seeders
    // 灌成自己的倍数（每账号已有 MAX_PEERS_PER_USER=10 的表配额，但 10 条
    // 仍足以让「1 个做种的人」显示成 10 个）。权威计数在 snatches（按
    // user+torrent 唯一），实时口径与之对齐：同一用户在同一 swarm 内
    // seeder / leecher 各只计一次。
    // 2026-12-14 起仅测试使用（口径说明见上，`counts` 是产品侧入口）。
    #[cfg(test)]
    pub fn count_seeders(&self, info_hash: &str) -> usize {
        self.respond(info_hash, 0, 0).seeders
    }

    #[cfg(test)]
    pub fn count_leechers(&self, info_hash: &str) -> usize {
        self.respond(info_hash, 0, 0).leechers
    }

    /// `(seeders, leechers)`：一次 GC + 一遍遍历（scrape 热路径）。
    /// 不要写成两遍——`respond` 一次就同时产出两个计数。
    pub fn counts(&self, info_hash: &str) -> (usize, usize) {
        let v = self.respond(info_hash, 0, 0);
        (v.seeders, v.leechers)
    }

    /// 回连抽样候选快照（策略在 probes.rs：热 swarm 优先 + 未测轮转；
    /// 2026-10-07 保种组审计 P2 抽出，table.rs 只负责收集不负责选取）。
    pub(crate) fn probe_candidates(
        &self,
    ) -> Vec<crate::peers::probes::SwarmCandidates> {
        self.swarms
            .iter()
            .map(|s| crate::peers::probes::SwarmCandidates {
                hot: s.peers.values().any(|p| !p.is_seeder()),
                peers: s
                    .peers
                    .values()
                    .filter_map(|p| {
                        // 回连探测按主端点（v4 优先）单值口径：`connectable`
                        // 本来就是每 peer 一个值，逐族探测会让测量值在两族间
                        // 来回刷新（10-08 的粘滞判据吃的就是这个单值）。
                        let ep = p.primary()?;
                        Some((
                            p.key.clone(),
                            ep.ip.clone(),
                            ep.port,
                            p.connectable,
                            p.is_seeder(),
                        ))
                    })
                    .collect(),
            })
            .collect()
    }

    /// 交叉上报校验：给定 info_hash + peer_id，返回该 peer 的 user_id，
    /// 仅当它是**当前存活且在做种**（left=0）的真实 peer 时返回。
    /// leecher 声明「我从这个 peer 下载了 N 字节」时，tracker 用它把
    /// peer_id 解析成可计费的上传者账号，并拒绝：
    ///   · 不存在的 peer_id（凭空捏造上传者）
    ///   · 指向自己（自己报自己下载 = 自己给自己刷上传）
    ///   · 指向 leecher/非做种 peer（只有做种者才能提供上传）
    /// 存活判定顺带做了 GC 语义外的惰性检查：peer 表本身按 TTL 除名，
    /// 这里只认表内现有行。
    pub fn corroboration_target(
        &self,
        info_hash: &str,
        peer_id: &str,
        leecher_id: i64,
    ) -> Option<i64> {
        self.gc_swarm(info_hash);
        let s = self.swarms.get(info_hash)?;
        let p = s.peers.get(peer_id)?;
        if !p.is_seeder() || !p.has_listening() {
            return None;
        }
        if p.user_id == leecher_id {
            return None; // 自报自下载
        }
        Some(p.user_id)
    }
}
