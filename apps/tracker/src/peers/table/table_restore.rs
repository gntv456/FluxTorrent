//! Peer 表的**恢复侧**：把快照落回内存表（2026-12-15 自 table_persist.rs
//! 拆出，守 300 行门禁）。
//!
//! 只在启动预热路径用，不在 announce 热路径上。作为 `peers::table` 的
//! 子模块，可直接读写父模块的私有 `swarms` 字段。
//!
//! 核心保证见 [`PeerTable::restore_one`]：**不覆盖已在表的记录**。恢复在
//! 后台跑（见 main.rs），与在线 announce 并发——快照是过去的副本，必须
//! 给刚进来的 announce 让位。

use super::{PeerTable, Swarm, MAX_PEERS_PER_USER};
use crate::peers::{ttl_for, Peer};

impl PeerTable {
    /// 快照恢复（启动预热，旧单键形态）：只恢复未超时的 peer
    /// （按 last_seen + 分档 TTL 判定）。
    pub fn restore(&self, snap: Vec<(String, Vec<Peer>)>) -> usize {
        let now = chrono::Utc::now();
        snap.into_iter()
            .flat_map(|(_, peers)| peers)
            .filter(|p| alive_at(p, now))
            .map(|p| usize::from(self.restore_one(p)))
            .sum()
    }

    /// 分桶恢复（分块快照用）。返回落表条数；超时 peer 直接丢弃。
    pub(crate) fn restore_batch(&self, peers: Vec<Peer>) -> usize {
        let now = chrono::Utc::now();
        peers
            .iter()
            .filter(|p| alive_at(p, now))
            .map(|p| usize::from(self.restore_one(p.clone())))
            .sum()
    }

    /// 把一条快照记录落表，**桶里已有这条 peer 就不写**。返回是否落表。
    ///
    /// 为什么不直接 `upsert`：那是无条件覆盖。恢复与在线 announce 并发，
    /// 同一个 `(info_hash, peer_id)` 若已被恢复期间进来的 announce 写过，
    /// 快照里的旧值（`last_seen` / `uploaded` / `downloaded` 都停在上一轮
    /// 快照）会把它覆盖回去——announce 事件按累计量差值计费，回拨让这次
    /// 的增量少计、下次 announce 才补回。
    ///
    /// 判定与写入必须在 `entry().or_default()` 拿到的写锁**里面**完成：
    /// 先 `get()` 判定、放锁、再 `upsert`，两步之间 announce 能插入一条
    /// 更新的记录，随后照样被覆盖。同一个条目的写锁互斥 ⇒ 持锁期间不可能
    /// 有 announce 写进这个桶。写入逻辑逐字复刻 `upsert` 的首次写入分支
    /// （含每账号配额）；不复用 `upsert` 是因为它自己拿锁，持锁再调会死锁。
    ///
    /// 不会留空桶：`or_default()` 对全新的 info_hash 先建空桶再判定，而全新
    /// 的桶必然判定为「没有这条」⇒ 一定走到写入。
    fn restore_one(&self, peer: Peer) -> bool {
        let mut s = self.swarms.entry(peer.key.info_hash.clone()).or_default();
        if s.peers.contains_key(peer.key.peer_id.as_str()) {
            return false;
        }
        let Swarm { peers } = &mut *s;
        let uid = peer.user_id;
        peers.insert(peer.key.peer_id.clone(), peer);
        // 每账号每 swarm 配额：与 `upsert` 同口径
        if peers.len() > MAX_PEERS_PER_USER {
            let mut mine: Vec<_> = peers
                .values()
                .filter(|p| p.user_id == uid)
                .map(|p| (p.last_seen, p.key.peer_id.clone()))
                .collect();
            if mine.len() > MAX_PEERS_PER_USER {
                let over = mine.len() - MAX_PEERS_PER_USER;
                mine.sort_unstable_by_key(|(seen, _)| *seen);
                for (_, pid) in mine.into_iter().take(over) {
                    peers.remove(&pid);
                }
            }
        }
        true
    }
}

/// `p` 在 `now` 时刻是否未超时（恢复判定与 GC 同口径）。
fn alive_at(p: &Peer, now: chrono::DateTime<chrono::Utc>) -> bool {
    now.signed_duration_since(p.last_seen)
        .to_std()
        .unwrap_or_default()
        < ttl_for(p.left)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(ih: &str, pid: &str, user: i64) -> Peer {
        Peer {
            key: crate::peers::PeerKey {
                info_hash: ih.into(),
                peer_id: pid.into(),
            },
            v4: None,
            v6: None,
            uploaded: 0,
            downloaded: 0,
            left: 0,
            last_seen: chrono::Utc::now(),
            user_id: user,
            connectable: crate::peers::CONN_UNTESTED,
        }
    }

    /// 分块恢复与整表恢复同语义：超时 peer 不落表。
    #[test]
    fn restore_batch_drops_expired_peers() {
        let mk_stale = |secs: i64| {
            let mut p = mk("aa", "old", 1);
            p.last_seen = chrono::Utc::now() - chrono::Duration::seconds(secs);
            p
        };
        // seeder 的 TTL = 2×interval+120；测试进程未调 set_interval_secs，
        // 基准是静态量缺省 1800 ⇒ 3720s。取 7200s 稳在窗外，不依赖具体档位。
        let t = PeerTable::new();
        let n = t.restore_batch(vec![mk("aa", "new", 1), mk_stale(7200)]);
        assert_eq!(n, 1, "只有未超时的那条落表");
        assert_eq!(t.len(), 1);
        // 整表恢复与分块恢复同口径
        let t2 = PeerTable::new();
        assert_eq!(t2.restore(vec![("aa".into(), vec![mk_stale(7200)])]), 0);
    }

    /// 核心保证：恢复**不覆盖**已在表的记录。
    ///
    /// 恢复与在线 announce 并发：同一个 peer 若已被恢复期间的 announce
    /// 写过，快照里的旧值（停在上一轮快照的 last_seen / 累计量）必须让位。
    /// 用 `upsert` 落快照会把它覆盖回去——累计量回拨 ⇒ 这一次 announce 的
    /// 增量少计。两条恢复路径（整表 / 分块）都必须遵守。
    #[test]
    fn restore_never_overwrites_a_live_announce() {
        // 并发 announce 写入的「新」记录
        let fresh = {
            let mut p = mk("aa", "p1", 1);
            p.uploaded = 9_999;
            p.last_seen = chrono::Utc::now();
            p
        };
        // 上一轮快照里的「旧」记录：同 key，累计量更小
        let stale = {
            let mut p = mk("aa", "p1", 1);
            p.uploaded = 100;
            p.last_seen = chrono::Utc::now() - chrono::Duration::seconds(45);
            p
        };

        // 分块路径
        let t = PeerTable::new();
        assert!(t.upsert(fresh.clone()));
        assert_eq!(t.restore_batch(vec![stale.clone()]), 0, "在表的不得被覆盖");
        let key = crate::peers::PeerKey {
            info_hash: "aa".into(),
            peer_id: "p1".into(),
        };
        assert_eq!(t.left_of(&key), Some(0));
        assert_eq!(
            t.clone_swarm("aa").unwrap()[0].uploaded,
            9_999,
            "累计量必须是在线 announce 的值"
        );
        assert_eq!(t.len(), 1, "不产生重复条目");

        // 整表路径
        let t2 = PeerTable::new();
        assert!(t2.upsert(fresh));
        assert_eq!(t2.restore(vec![("aa".into(), vec![stale])]), 0);
        assert_eq!(t2.clone_swarm("aa").unwrap()[0].uploaded, 9_999);

        // 不在表里的照常落表（否则恢复就失效了）
        let t3 = PeerTable::new();
        assert_eq!(t3.restore_batch(vec![mk("bb", "p2", 1)]), 1);
        assert_eq!(t3.len(), 1);
        // 同一批快照里重复的 key 只落一条
        let t4 = PeerTable::new();
        assert_eq!(
            t4.restore_batch(vec![mk("cc", "p3", 1), mk("cc", "p3", 1)]),
            1
        );
        assert_eq!(t4.len(), 1);
    }

    /// `restore_one` 的配额与 `upsert` 同口径：同一账号在一个 swarm 里
    /// 不超过 `MAX_PEERS_PER_USER` 条。
    #[test]
    fn restore_respects_per_user_quota() {
        let t = PeerTable::new();
        let snap: Vec<Peer> = (0..25)
            .map(|i| {
                let mut p = mk("aa", &format!("p{i:02}"), 7);
                p.last_seen = chrono::Utc::now() - chrono::Duration::seconds(i);
                p
            })
            .collect();
        let n = t.restore_batch(snap);
        assert_eq!(n, 25, "每条都算「落表」（配额淘汰的是更旧的）");
        assert_eq!(
            t.clone_swarm("aa").unwrap().len(),
            super::MAX_PEERS_PER_USER,
            "恢复后同账号条数不得超过配额"
        );
    }
}
