//! 端点形状用例（从 peers/tests.rs 拆出，300 行门禁）：
//! v4/v6 分槽、port=0 不计不下发、双栈 announce 互相不覆盖。

use super::mk_peer;
use super::model::Endpoint;
use crate::peers::Peer;

/// 审计 10-06 第 5 条：port=0 的 peer 不可连接，计数口径应与下发一致
#[test]
fn port_zero_not_counted() {
    let t = super::PeerTable::new();
    t.upsert(Peer {
        v4: Some(Endpoint {
            ip: "10.0.0.1".into(),
            port: 0,
        }),
        v6: None,
        ..mk_peer("abc", "p0", 0)
    });
    t.upsert(mk_peer("abc", "p1", 0));
    assert_eq!(t.count_seeders("abc"), 1);
}

/// 一个 peer 的两族端点分别进 peers / peers6（BEP 3 / BEP 7）
#[test]
fn snapshot_splits_v4_v6() {
    let t = super::PeerTable::new();
    let mut p4 = mk_peer("abc", "p4", 0);
    p4.set_endpoint("192.168.1.2", 51413);
    let mut p6 = mk_peer("abc", "p6", 0);
    p6.v4 = None;
    p6.set_endpoint("2001:db8::5", 51413);
    t.upsert(p4);
    t.upsert(p6);
    let snap = t.snapshot("abc", 50, 0);
    assert_eq!(snap.v4.len(), 1);
    assert_eq!(snap.v6.len(), 1);
    assert_eq!(
        snap.v6[0].ip,
        [0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5]
    );
}

/// BEP 7：同一 `(info_hash, peer_id)` 的 v4 与 v6 announce 各自留档。
/// 旧写法只有一格 `ip`：客户端先 v4 后 v6 上报时 v4 端点被覆盖，此后 v4 对端
/// 永远拿不到它的地址（下发的就是那个不可达端点）。
#[test]
fn dual_stack_announce_keeps_both_endpoints() {
    let t = super::PeerTable::new();
    let mut p = mk_peer("abc", "pd", 0);
    p.set_endpoint("192.168.1.9", 6881);
    t.upsert(p);
    // 第二发同一 peer_id，只报 v6（v4 槽位留空 = 这次没报 v4）
    let mut p6 = mk_peer("abc", "pd", 0);
    p6.v4 = None;
    p6.set_endpoint("2001:db8::9", 6881);
    t.upsert(p6);
    let snap = t.snapshot("abc", 50, 999);
    assert!(
        snap.v4.iter().any(|e| e.port == 6881),
        "v6 那一发不该抹掉已存的 v4 端点"
    );
    assert!(
        snap.v6.iter().any(|e| e.port == 6881),
        "两族要同时出现在各自列表里"
    );
    // 一条记录 = 一个 peer_id，实时计数不因为双栈翻倍
    assert_eq!(t.count_seeders("abc"), 1);
}

/// 佐证目标必须解析成 user_id；leecher、port=0、自报自下载都要拒。
/// （本体用例仍在 peers/tests.rs，这里只补一条端点维度的：port=0 的两族
/// 都没有监听端口时不得被佐证。）
#[test]
fn corroboration_ignores_peer_without_listening_port() {
    let t = super::PeerTable::new();
    t.upsert(Peer {
        user_id: 5,
        v4: Some(Endpoint {
            ip: "10.0.0.5".into(),
            port: 0,
        }),
        v6: Some(Endpoint {
            ip: "2001:db8::5".into(),
            port: 0,
        }),
        ..mk_peer("abc", "quiet5", 0)
    });
    assert_eq!(t.corroboration_target("abc", "quiet5", 1), None);
}

/// 2026-12-14 读路径合并的等价性：`respond` 一次遍历同时产出的计数与
/// 列表，必须与「各走各的口径」逐项一致。最容易错的是——列表被 numwant
/// 截断后计数也跟着只数了前几个。这里刻意让桶里远超上限：
/// 8 个账号各 1 个做种 peer + 2 个下载 peer，numwant 只要 3。
#[test]
fn respond_counts_whole_swarm_even_when_list_is_truncated() {
    let t = super::PeerTable::new();
    for i in 1..=8i64 {
        let mut p = mk_peer("abc", &format!("s{i:02x}"), 0);
        p.user_id = i;
        p.set_endpoint(&format!("10.0.{}.{}", i, 1), 6881);
        t.upsert(p);
    }
    for i in 1..=2i64 {
        let mut p = mk_peer("abc", &format!("l{i:02x}"), 100);
        p.user_id = 10 + i;
        p.set_endpoint(&format!("10.1.{}.{}", i, 1), 6881);
        t.upsert(p);
    }

    let v = t.respond("abc", 3, 0);
    assert_eq!(v.snap.v4.len() + v.snap.v6.len(), 3, "列表按 numwant 截断");
    assert_eq!(v.seeders, 8, "计数是全桶去重，不随列表截断");
    assert_eq!(v.leechers, 2);
    // 「与合并前实现一致」不在这里比：`count_seeders` / `snapshot` 现在都
    // 委托给 `respond`，拿它们当对照是自己比自己。独立基准（HEAD 0564dee4
    // 的合并前实现）在 respond_diff.rs。

    // numwant=0：列表空，计数照常（客户端明确不要列表）
    let z = t.respond("abc", 0, 0);
    assert!(z.snap.v4.is_empty() && z.snap.v6.is_empty());
    assert_eq!((z.seeders, z.leechers), (8, 2));

    // 排除自己：user 1 的 s01（10.0.0.1）不出现在列表里，其余 9 个照发；
    // 计数是全桶口径，不因排除自己而少（去重后仍是 8 个做种账号）
    let mine = t.respond("abc", 50, 1);
    assert_eq!(mine.snap.v4.len(), 9);
    assert!(
        !mine.snap.v4.iter().any(|p| p.ip == [10, 0, 1, 1]),
        "自己账号的 peer 不得出现在列表里"
    );
    assert_eq!(mine.seeders, 8);
}
