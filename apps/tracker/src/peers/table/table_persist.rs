//! Peer 表的快照导出（从 table.rs 拆出，同受 300 行门禁约束）。
//!
//! 只在快照落盘路径用，不在 announce 热路径上。作为 `peers::table` 的
//! 子模块，可直接读父模块的私有 `swarms` 字段，无需为此放宽可见性。
//! 恢复侧（把快照落回表）在 `table_restore.rs`。
//!
//! 2026-12-14 快照形态改造：导出从「全表深克隆成一个大 Vec」改为**两步法**
//! （[`PeerTable::export_keys`] + [`PeerTable::clone_swarm`]）。旧形态在
//! 80 万 peer 下每轮要先克隆出 ~1.7GB 的 Vec 再序列化，峰值是常驻内存的
//! 两倍多；现在任一时刻只持有一批的克隆，其余桶在被轮到之前不占内存。
//!
//! ⚠ 为什么不能 `for b in table.iter() { redis_query(b).await }`：DashMap 的
//! `iter()` 在迭代期间**持有当前分片的读锁**（guard 存在迭代器里，进入
//! 分片到离开分片一直持有；见 dashmap 6.2.1 `iter.rs::Iter::next`）。把
//! Redis 往返放进去 ⇒ 那个分片上**所有 announce 写入被阻塞**到往返完成，
//! Redis 一慢（AOF 重写/网络抖动）announce 就成片卡住。
//!
//! 两步法：① `iter()` 只收集键（23k 个 40 字节串 ≈ 1MB，纯 CPU，迭代器
//! 在函数返回前销毁 ⇒ 锁立即释放）；② 逐键 `get()` 拿**单个条目**的读
//! guard，克隆这一个桶后立刻 drop，再去 IO。锁粒度 = 单桶，持锁时间 =
//! 克隆一个桶。（按分片克隆需要 dashmap 的 `raw-api` feature，本项目没开，
//! 不为这个开。）

use super::PeerTable;
use crate::peers::Peer;

impl PeerTable {
    /// 步骤①：收集全部 swarm 键。纯 CPU；迭代器在返回前销毁，不把任何
    /// 分片锁带出函数。
    pub(crate) fn export_keys(&self) -> Vec<String> {
        self.swarms.iter().map(|s| s.key().clone()).collect()
    }

    /// 步骤②：按键克隆一个 swarm。返回 `None` = 该键在①之后已被移除
    /// （空桶回收 / stopped），调用方跳过即可。返回值是克隆，**不持锁**。
    pub(crate) fn clone_swarm(&self, info_hash: &str) -> Option<Vec<Peer>> {
        let s = self.swarms.get(info_hash)?;
        Some(s.peers.values().cloned().collect())
    }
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

    /// 两步导出必须覆盖全表：peer 总数与 swarm 总数一个不丢。
    #[test]
    fn export_keys_and_clone_cover_every_swarm_and_peer() {
        let t = PeerTable::new();
        for i in 0..200 {
            t.upsert(mk(&format!("{i:03x}"), "p1", 1));
        }
        t.upsert(mk("aaa", "p2", 1));
        let keys = t.export_keys();
        assert_eq!(keys.len(), t.swarms(), "键数 = swarm 数");
        let mut peers = 0usize;
        for k in &keys {
            peers += t.clone_swarm(k).expect("键来自刚导出的表").len();
        }
        assert_eq!(peers, t.len(), "peer 数必须对得上");
    }

    /// 导出的是克隆：改它不动表。
    #[test]
    fn clone_swarm_returns_independent_copy() {
        let t = PeerTable::new();
        t.upsert(mk("aa", "p1", 1));
        let mut peers = t.clone_swarm("aa").expect("应含 aa");
        peers[0].left = 999;
        let key = crate::peers::PeerKey {
            info_hash: "aa".into(),
            peer_id: "p1".into(),
        };
        assert_eq!(t.left_of(&key), Some(0), "改克隆不得回写表内值");
    }

    /// 核心保证：拿着克隆的时候表仍可读可写——克隆不携带任何锁。
    /// 若 `clone_swarm` 把读 guard 带了出来，这里的写会卡死（测试挂死）；
    /// 为此先把锁探针放进子线程并 join 带超时，挂死也能以失败收场。
    #[test]
    fn clone_swarm_holds_no_lock_after_return() {
        let t = std::sync::Arc::new(PeerTable::new());
        for i in 0..64 {
            t.upsert(mk(&format!("{i:02x}"), "x", 2));
        }
        let held = t.clone_swarm("00").expect("应含 00");
        assert!(!held.is_empty());
        let (t2, held2) = (t.clone(), held.clone());
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            // 子线程：在主线程仍持有 `held` 期间对同一张表写入并重读
            let mut ok = true;
            for i in 0..64 {
                t2.upsert(mk(&format!("{i:02x}"), "y", 3));
            }
            for i in 0..64 {
                ok &= t2.clone_swarm(&format!("{i:02x}")).is_some();
            }
            let _ = tx.send((ok, held2.len()));
        });
        match rx.recv_timeout(std::time::Duration::from_secs(5)) {
            Ok((ok, n)) => {
                assert!(ok, "持克隆期间表必须可读可写");
                assert!(n > 0);
            }
            Err(_) => {
                panic!("clone_swarm 返回后表被锁住（子线程 5s 内没写完）")
            }
        }
    }

    /// 时间切片语义：①之后新增的 swarm 不在本轮键集里；①之后被移除的键
    /// `clone_swarm` 返回 `None`（调用方跳过），不 panic、不写空桶。
    #[test]
    fn export_is_a_point_in_time_snapshot() {
        let t = PeerTable::new();
        t.upsert(mk("aa", "p1", 1));
        t.upsert(mk("bb", "p2", 1));
        let keys = t.export_keys();
        assert_eq!(keys.len(), 2);
        t.upsert(mk("cc", "p3", 1)); // ①之后新增
        let key = crate::peers::PeerKey {
            info_hash: "bb".into(),
            peer_id: "p2".into(),
        };
        assert!(t.remove_owned(&key, 1)); // ①之后移除
        assert!(!keys.iter().any(|k| k == "cc"), "新增的不在本轮键集");
        assert_eq!(t.clone_swarm("cc").map(|p| p.len()), Some(1));
        assert!(t.clone_swarm("bb").is_none(), "已移除的键返回 None");
        assert!(t.clone_swarm("never").is_none());
    }
}
