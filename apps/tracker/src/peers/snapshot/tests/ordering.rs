//! 快照轮次之间的先后顺序（时序专项）。
//!
//! 要钉的性质：旧空间清理是「本轮的尾巴」，在 `next_round` **返回之前**
//! 完成——① 等过宽限期才清（握着旧 slot 的读者不会读成空桶），② 返回时
//! 旧空间已空（稳态只有一份完整快照，不多占一个周期），③ 清理不可能落
//! 到下一轮写入里（同一个任务里顺序执行）。
//!
//! ③ 的回归防线：三轮 a→b→a。第三轮写回 a 之后等一个宽限期，a 里必须
//! 仍有第三轮写的桶——任何「迟到的清理任务」版本都会在这里把数据删掉。
//! （「读 cur 失败 ⇒ 本轮放弃」是纯函数 `plan_round` 的职责，单测在
//! `tests/plan.rs`；注入真实 Redis 故障会让 ConnectionManager 进入重连退避，
//! 测试挂住而不是失败，所以不在这里做。）
use super::*;

#[tokio::test]
async fn cleanup_happens_inside_the_round_and_never_touches_the_next() {
    let _g = lock_serial().await;
    let Some(mut c) = conn().await else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    wipe(&mut c).await;
    let mut lp = SnapshotLoop::new();

    // 第一轮 → a（首轮：没有旧空间可清，不该等宽限）
    let t0 = std::time::Instant::now();
    assert_eq!(
        lp.next_round(&c, &table(&[("aa", &["01"]), ("bb", &["02"])]), 60)
            .await,
        2
    );
    let a = cur(&mut c).await;
    assert!(
        t0.elapsed() < std::time::Duration::from_secs(GRACE_SECS),
        "首轮没有旧空间，不该等宽限：{:?}",
        t0.elapsed()
    );

    // 第二轮 → b：切走 a。next_round 返回时——
    let t1 = std::time::Instant::now();
    assert_eq!(lp.next_round(&c, &table(&[("cc", &["03"])]), 60).await, 1);
    let waited = t1.elapsed();
    let b = cur(&mut c).await;
    assert_ne!(a, b);
    // ① 等过宽限才清（握着旧 slot 的读者在此期间仍能读到完整旧快照）
    assert!(
        waited >= std::time::Duration::from_secs(GRACE_SECS),
        "清旧空间前必须等过宽限期，实际只用了 {waited:?}"
    );
    // ② 返回时旧空间已空：不多占一个周期
    assert_eq!(slot_len(&mut c, &a).await, 0, "返回时旧空间应已清空");
    assert_eq!(slot_len(&mut c, &b).await, 1, "当前空间完好");

    // 第三轮写回 a。之后等一个宽限期：a 里必须仍有第三轮的桶。
    assert_eq!(lp.next_round(&c, &table(&[("dd", &["04"])]), 60).await, 1);
    assert_eq!(cur(&mut c).await, a, "第三轮应写回 a");
    tokio::time::sleep(std::time::Duration::from_secs(GRACE_SECS + 1)).await;
    assert_eq!(
        slot_len(&mut c, &a).await,
        1,
        "第三轮写进 a 的数据不得被迟到的旧清理任务删掉"
    );
    let r = PeerTable::new();
    assert_eq!(read_snapshot(&c, &r).await, 1, "当前空间完好：只有 dd");
    assert_eq!(r.counts("dd"), (1, 0));
    assert_eq!(r.counts("aa"), (0, 0), "a 里第一轮的残留不得混入");
    assert_eq!(slot_len(&mut c, &b).await, 0, "上一轮的 b 已清");

    wipe(&mut c).await;
}
