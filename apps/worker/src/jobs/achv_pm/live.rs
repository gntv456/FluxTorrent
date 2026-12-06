//! `grant_pms` 的真库测试（`#[ignore]` 门控，CI 无库）。调生产函数本身——
//! 它拼出的 SQL 原样进 PG；「写得进 jsonb」「闸门挡住积压」只有真执行能证明。
//!
//! 跑法（仓库根）：
//! cargo test --manifest-path apps/worker/Cargo.toml
//!   --bin flux-worker achv_pm -- --ignored --nocapture
//!
//! 夹具与拆除见 fixture.rs。主体返回 Result：ensure! 失败会提前 return，
//! 所以拆除放在测试函数里**无条件**执行，不放在 body 的末尾。

use super::super::achv_dormant::{metrics_cte, unions_sql};
use super::fixture::Fixture;
use super::fixture::{
    assert_clean, granted_at, pin_round_start, pm_counts, pool, setup,
    shift_granted, teardown,
};
use super::grant_pms;
use sqlx::PgPool;

/// 三个断言一次跑完（同一个造的夹具，按顺序切换 granted_at）：
///   A. granted_at = 3 天前（积压）            → 0 封
///   B. granted_at = 本轮开始之后（新授予）     → 恰好 1 封，params 是 jsonb 对象
///   C. 再调一次（已发过）                      → 0 封（幂等）
#[tokio::test]
#[ignore]
async fn achievement_pm_live_db_backlog_skipped_new_sent_idempotent() {
    let db = pool().await;
    let b = setup(&db).await;
    let r = body(&db, &b).await;
    teardown(&db, &b).await;
    r.expect("live db 断言");
    assert_clean(&db, &b).await;
}

async fn body(db: &PgPool, b: &Fixture) -> anyhow::Result<()> {
    use anyhow::ensure;
    // 与生产同源的 CTE 片段（复用 achv_dormant 的构造器，不手写）
    let (cols, names) = metrics_cte(db).await?;
    let unions = unions_sql(&names);
    let start = pin_round_start(db).await;

    // 夹具自检：这一行必须在 due 里。否则下面的「0 封」可能只是没选中，
    // 不是闸门挡住——那就测了个寂寞。
    let in_due: i64 = sqlx::query_scalar(&format!(
        "WITH metrics AS (
             SELECT u.id AS user_id{cols} FROM users u WHERE u.status < 2
         ),
         m AS ({unions}),
         due AS (
             SELECT m.user_id, d.id AS def_id FROM m
             JOIN achievement_defs d
               ON d.metric = m.metric AND m.val >= d.threshold
         )
         SELECT count(*) FROM due WHERE user_id = $1 AND def_id = $2"
    ))
    .bind(b.uid)
    .bind(b.def_id)
    .fetch_one(db)
    .await?;
    ensure!(in_due == 1, "夹具：造的行应落在 due 里（实际 {in_due}）");

    // A. 积压：granted_at 早于本轮开始 → 不发
    shift_granted(db, b, "-3 days").await;
    let pre = pm_counts(db, b.uid, &b.code).await.0;
    ensure!(pre == 0, "夹具：A 步之前不该有通知（有 {pre} 封）");
    let sent_a = grant_pms(db, &cols, &unions).await?;
    ensure!(
        sent_a == 0 && pm_counts(db, b.uid, &b.code).await.0 == 0,
        "A 积压不应发：sent={sent_a}"
    );

    // B. 新授予：granted_at 落在本轮开始之后 → 恰好 1 封，params 是 jsonb 对象
    shift_granted(db, b, "1 second").await;
    ensure!(
        granted_at(db, b).await >= start,
        "夹具：B 步 granted_at 应晚于本轮开始"
    );
    let sent_b = grant_pms(db, &cols, &unions).await?;
    let (cnt_b, ok_b) = pm_counts(db, b.uid, &b.code).await;
    ensure!(
        sent_b == 1 && cnt_b == 1 && ok_b == 1,
        "B 新授予应恰好发 1 封且 params 为 jsonb 对象：sent={sent_b} db={cnt_b} ok={ok_b}"
    );

    // C. 幂等：已发过 → 0 封
    let sent_c = grant_pms(db, &cols, &unions).await?;
    ensure!(sent_c == 0, "C 已发过不应重发：sent={sent_c}");
    Ok(())
}

/// 清理可靠性：故意留一封脏通知，断言 teardown 能把库还原干净——
/// 证明上面那个测试失败时也不会留垃圾。
#[tokio::test]
#[ignore]
async fn achievement_pm_live_db_teardown_cleans_dirty_state() {
    let db = pool().await;
    let b = setup(&db).await;
    let ins = sqlx::query(
        "INSERT INTO messages (sender_id, receiver_id, subject, body, params)
         VALUES (NULL, $1, '成就达成', 'test',
                 jsonb_build_object('def_code', $2::text))",
    )
    .bind(b.uid)
    .bind(&b.code)
    .execute(&db)
    .await
    .expect("造脏通知");
    assert_eq!(ins.rows_affected(), 1, "夹具：通知应已写入");
    assert_eq!(
        pm_counts(&db, b.uid, &b.code).await.0,
        1,
        "夹具：脏状态应成立"
    );

    teardown(&db, &b).await;

    assert_clean(&db, &b).await;
}
