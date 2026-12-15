//! 在**生产同构的执行器**里验证旧空间清理（2026-12-15 端到端踩坑后补）。
//!
//! tracker 进程是 actix runtime：`actix_web::rt::spawn` 的实现是
//! `tokio::task::spawn_local`（`LocalSet` 单线程）。其余协议测试都是普通
//! `#[tokio::test]`——在那里 `tokio::spawn` 的任务能自驱，所以「清理用
//! 后台任务做」的实现在协议测试里全绿，到了真实进程里却**不被驱动**：
//! 旧空间一直拖到下一轮开头才清，稳态始终两份完整快照（端到端实测：
//! 切走 50 秒后旧空间仍是满的）。
//!
//! 这条用例跑在 `actix_web::rt::System` 里，并用 `actix_web::rt::spawn`
//! 驱动轮次——与 main.rs 的调用方式同构。断言生产真正关心的可观察结果：
//! **一轮写完、切走之后，旧空间在 `next_round` 返回时已经变空**。
//! 靠后台任务做的清理在这里过不了。
//!
//! 用 `System::new().block_on` 而不是 `#[actix_web::rt::test]`：后者展开
//! 后引用 `actix_rt` 这个 crate 名，而 tracker 没有直接依赖它。

use super::*;

/// 跑两轮（第二轮切走第一轮的空间），返回 `(旧空间, 当前空间, 旧空间剩余桶数)`。
async fn two_rounds(
    c: &redis::aio::ConnectionManager,
) -> (String, String, usize) {
    let mut lp = SnapshotLoop::new();
    let t1 = table(&[("aa", &["01"]), ("bb", &["02"])]);
    let t2 = table(&[("cc", &["03"])]);
    let _ = lp.next_round(c, &t1, 60).await;
    let mut probe = c.clone();
    let old = cur(&mut probe).await;
    let _ = lp.next_round(c, &t2, 60).await;
    let now = cur(&mut probe).await;
    (old.clone(), now, slot_len(&mut probe, &old).await)
}

#[test]
fn old_slot_is_empty_when_the_round_returns() {
    let Ok(url) = std::env::var("TEST_REDIS_URL") else {
        eprintln!("TEST_REDIS_URL 未设置，跳过");
        return;
    };
    actix_web::rt::System::new().block_on(async move {
        // 与其余用例共用同一组常量键 ⇒ 同样必须持串行锁（否则并发的
        // `wipe` 会互相清掉对方的数据）。`tokio::sync::Mutex` 不绑定
        // runtime：actix 的 LocalSet 本就是 tokio，在这里 `.await` 即可。
        let _g = lock_serial().await;
        let c: redis::aio::ConnectionManager = redis::Client::open(url)
            .unwrap()
            .get_connection_manager()
            .await
            .unwrap();
        let mut w = c.clone();
        wipe(&mut w).await;
        // 与生产同构：轮次跑在 `actix_web::rt::spawn`（spawn_local）起的
        // 任务里。`block_on` 的 future 本身也在这个 System 的 LocalSet 上。
        let c2 = c.clone();
        let handle = actix_web::rt::spawn(async move {
            let r = two_rounds(&c2).await;
            let mut w = c2.clone();
            wipe(&mut w).await;
            r
        });
        let (old, now, left) = handle.await.unwrap();
        assert!(!old.is_empty() && old != now, "前置：第二轮确实切走了空间");
        assert_eq!(
            left, 0,
            "next_round 返回时旧空间必须已清空：靠后台任务做的清理在 \
             actix runtime 里不被驱动，会一直拖到下一轮"
        );
    });
}
