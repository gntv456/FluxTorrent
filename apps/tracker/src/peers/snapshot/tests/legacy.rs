//! 快照协议的边界与衔接：旧单键兼容、脏状态、空快照、消失的 swarm、
//! 桶与游标的寿命。辅助函数与串行锁在父模块（`super::*`）。
//! 旧空间清理的时序（宽限 / 返回时已清 / 不落进下一轮）在 `ordering.rs`。
use super::*;

/// ④ 升级窗口：只有旧单键、没有分块键 ⇒ 仍按旧格式恢复。
/// ⑤ 脏状态：有分块桶但 `cur` 缺失 ⇒ 不读半批，回退旧单键。
#[tokio::test]
async fn legacy_key_is_honored_when_chunked_snapshot_absent() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;

    let legacy =
        vec![("aa".to_string(), vec![mk("aa", "01", 1), mk("aa", "02", 1)])];
    let raw = serde_json::to_string(&legacy).unwrap();
    let _: Result<(), _> = c.set(LEGACY_KEY, raw).await;

    // ④
    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 2);
    assert_eq!(r.len(), 2);

    // ⑤：桶已经在某个空间里，但 cur 不在（首轮写完前游标过期/被清）
    put_raw(&mut c, "a", "zz", &["42"]).await;
    let r2 = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r2).await, 2, "回退旧单键");
    assert_eq!(r2.counts("zz"), (0, 0), "无 cur 的桶不得被读");

    wipe(&mut c).await;
}

/// ⑥ 空快照是合法快照：`cur` 在、当前空间为空 ⇒ 返回 0，
/// 不回退去读一份过期的旧单键。
#[tokio::test]
async fn empty_current_slot_does_not_fall_back_to_legacy() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 先写一轮让 cur 落下来，再模拟「表空了」：当前空间的桶全部过期
    assert_eq!(lp.next_round(&c, &table(&[("aa", &["01"])]), 60).await, 1);
    let now = cur(&mut c).await;
    let _: Result<(), _> = c.del(slot_key(&now, "aa")).await;

    // 同时留着一份旧单键（升级前残留），看它会不会被错误地恢复
    let legacy = vec![("old".to_string(), vec![mk("old", "09", 1)])];
    let _: Result<(), _> = c
        .set(LEGACY_KEY, serde_json::to_string(&legacy).unwrap())
        .await;

    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 0);
    assert_eq!(r.len(), 0, "空快照不得回退到旧单键");

    wipe(&mut c).await;
}

/// ⑦ 消失的 swarm 不跨轮残留：空间隔一轮才重写（a→b→a），写回 a 时
/// a 里还留着两轮前、本轮已消失的桶。HSET 够不着它——必须先清空。
#[tokio::test]
async fn vanished_swarm_does_not_survive_round_trip() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 第一轮 → a：aa + bb
    assert_eq!(
        lp.next_round(&c, &table(&[("aa", &["01"]), ("bb", &["02"])]), 60)
            .await,
        2
    );
    // 第二轮 → b：只有 cc（aa、bb 都消失）
    assert_eq!(lp.next_round(&c, &table(&[("cc", &["03"])]), 60).await, 1);
    // 第三轮 → 回到 a：只有 dd。a 里此刻还躺着第一轮的 aa 与 bb。
    assert_eq!(lp.next_round(&c, &table(&[("dd", &["04"])]), 60).await, 1);
    assert_eq!(cur(&mut c).await, "a", "第三轮应写回 a");

    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 1, "只读到第三轮的 1 条");
    assert_eq!(r.swarms(), 1, "第一轮残留的 aa/bb 不得复活");
    assert_eq!(r.counts("aa"), (0, 0));
    assert_eq!(r.counts("bb"), (0, 0));
    assert_eq!(r.counts("cc"), (0, 0), "上一轮（b 空间）的 cc 也不该混入");
    assert_eq!(r.counts("dd"), (1, 0));

    wipe(&mut c).await;
}

/// ⑧ 表空了也要切 `cur`：否则 cur 继续指上一轮，那一轮的桶带 TTL 会陆续
/// 过期——恢复方读到越来越残缺的旧数据，详情页 `available=true` 掩盖了
/// 「现在其实没人」。
#[tokio::test]
async fn empty_table_switches_cur_to_an_empty_slot() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    assert_eq!(
        lp.next_round(&c, &table(&[("aa", &["01"]), ("bb", &["02"])]), 60)
            .await,
        2
    );
    let cur1 = cur(&mut c).await;

    // 表空：所有 peer 都超时/被移除后的真实状态
    assert_eq!(lp.next_round(&c, &PeerTable::new(), 60).await, 0);
    let cur2 = cur(&mut c).await;
    assert_ne!(cur1, cur2, "空表也必须切到新空间");

    let r = PeerTable::new();
    assert_eq!(
        read_snapshot(&c, &r).await,
        0,
        "读到的是空，不是上一轮的残影"
    );
    assert_eq!(r.len(), 0);

    wipe(&mut c).await;
}

/// ⑩ 脏 `cur`（不是 a/b）：当作首轮写 a，且**不清任何空间**——脏值不代表
/// a/b 里哪个还在被读。
#[tokio::test]
async fn dirty_cur_writes_to_a_and_clears_nothing() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // b 空间里先摆一个桶（上一进程留下的），cur 是脏值
    put_raw(&mut c, "b", "zz", &["42"]).await;
    let _: Result<(), _> = c.set(CUR_KEY, "garbage").await;

    assert_eq!(lp.next_round(&c, &table(&[("aa", &["01"])]), 60).await, 1);
    assert_eq!(cur(&mut c).await, "a", "脏 cur 当作首轮：写 a");
    // a 是写入前被清空的目标空间 ⇒ 只有本轮的 aa
    assert_eq!(slot_len(&mut c, "a").await, 1);
    // b 没有被清：脏 cur 不构成「b 是旧空间」的依据
    assert_eq!(slot_len(&mut c, "b").await, 1, "脏 cur 下不得清任何空间");

    wipe(&mut c).await;
}

/// ⑪ 桶与 `cur` 必须同寿：`cur` 若比桶活得久，快照循环一停摆（回滚 /
/// 假死）桶先过期、`cur` 还在 ⇒ 读方走分块分支拿到空桶、报
/// `available=true`，把「数据陈旧到过期」伪装成「当前没人」。
/// 对齐后 `cur` 不晚于桶消失 ⇒ 读方回落旧单键 ⇒ 如实报不可用。
#[tokio::test]
async fn cur_never_outlives_buckets() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 周期 1800s：旧写法桶固定 1800、cur = 2×1800 = 3600（cur 多活半小时）
    assert_eq!(lp.next_round(&c, &table(&[("aa", &["01"])]), 1800).await, 1);
    let slot = cur(&mut c).await;
    let cur_ttl: i64 = redis::cmd("TTL")
        .arg(CUR_KEY)
        .query_async(&mut c)
        .await
        .unwrap();
    let bucket_ttl: i64 = redis::cmd("TTL")
        .arg(slot_key(&slot, "aa"))
        .query_async(&mut c)
        .await
        .unwrap();
    assert!(cur_ttl > 0 && bucket_ttl > 0, "两者都必须带 TTL");
    // 桶先写、cur 后写，两者之间可能跨秒：容忍 1s 的写入时差
    assert!(
        cur_ttl <= bucket_ttl + 1,
        "cur 必须不晚于桶过期：cur={cur_ttl}s 桶={bucket_ttl}s"
    );
    // 对齐后的实际值也要钉住，免得「两者都写 1 秒」也能过上一条
    assert_eq!(cur_ttl, 3600, "周期 1800s ⇒ TTL = max(1800, 2×1800)");
    assert!(
        (3599..=3600).contains(&bucket_ttl),
        "桶与 cur 同一个 TTL：桶={bucket_ttl}s"
    );

    wipe(&mut c).await;
}
