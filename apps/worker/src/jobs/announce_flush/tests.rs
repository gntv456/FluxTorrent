//! `announce_flush` 的测试（从主文件按域拆出，守行数门 300）。
//! 无库单测直接跑；真库实测 `#[ignore]` 门控（CI 无数据库）：
//! `cargo test --bin flux-worker flush_user_snapshots_ -- --ignored`

use super::*;

/// 空集合直接返回，不开事务（不占连接池）。
#[tokio::test]
async fn empty_set_is_noop_without_db() {
    // 没有连接池也必须成功：证明空集合路径不触达 DB
    let r = flush_user_snapshots(&pool_placeholder(), &BTreeSet::new()).await;
    assert!(r.is_ok());
}

/// 占位池：空集合路径在连库之前就返回，这里构造一个永远连不上的池，
/// 一旦实现误触 DB，测试会以连接错误失败而不是假绿。
fn pool_placeholder() -> PgPool {
    sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://nobody:nobody@127.0.0.1:1/none")
        .expect("lazy pool")
}

async fn pool() -> sqlx::PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(4)
        .connect(&url)
        .await
        .expect("connect")
}

/// 互斥：另一条连接持有同一把咨询锁时，点刷让出（不阻塞、不更新）；
/// 锁释放后点刷正常执行、结果等于流水派生值。
///
/// 点刷是幂等重算、写回的值与现状一致，所以直接对库里已有的真实用户执行
/// 即可，不需要造数、也不改变任何余额；本地库上跑完无残留。
#[tokio::test]
#[ignore]
async fn flush_user_snapshots_yields_when_lock_held() {
    let db = pool().await;
    let ids: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM users ORDER BY id LIMIT 2")
            .fetch_all(&db)
            .await
            .expect("pick users");
    assert_eq!(ids.len(), 2, "本地库至少要有两个用户");
    let touched: BTreeSet<i64> = ids.iter().copied().collect();

    // ① 另一条连接持有同一把锁
    let mut holder = db.begin().await.expect("holder begin");
    let got: bool =
        sqlx::query_scalar("SELECT pg_try_advisory_xact_lock(hashtext($1))")
            .bind(USER_FLUSH_LOCK)
            .fetch_one(&mut *holder)
            .await
            .expect("holder lock");
    assert!(got, "holder 应拿到锁");

    // ② 此时点刷必须让出：立即返回 Ok，且没有改动任何行
    let before: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, downloaded FROM users WHERE id = ANY($1) ORDER BY id",
    )
    .bind(&ids)
    .fetch_all(&db)
    .await
    .expect("before");
    let t0 = std::time::Instant::now();
    flush_user_snapshots(&db, &touched)
        .await
        .expect("yield must be ok");
    let elapsed = t0.elapsed();
    let after: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, downloaded FROM users WHERE id = ANY($1) ORDER BY id",
    )
    .bind(&ids)
    .fetch_all(&db)
    .await
    .expect("after-yield");
    assert!(
        elapsed < std::time::Duration::from_secs(2),
        "让出路径不得阻塞，实际 {:?}",
        elapsed
    );
    assert_eq!(before, after, "让出路径不得改动任何行");

    // ③ 释放锁后点刷正常执行
    holder.rollback().await.expect("holder rollback");
    flush_user_snapshots(&db, &touched)
        .await
        .expect("flush must ok");

    // ④ 结果 = 流水派生值（权威口径）
    let actual: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT u.id, u.downloaded FROM users u \
         WHERE u.id = ANY($1) ORDER BY u.id",
    )
    .bind(&ids)
    .fetch_all(&db)
    .await
    .expect("after");
    let expect: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT u.id, (COALESCE(b.base_down,0) + COALESCE(l.d,0))::bigint \
         FROM users u \
         LEFT JOIN balance_baseline b ON b.user_id = u.id \
         LEFT JOIN (SELECT user_id, sum(delta_down) d FROM traffic_ledger \
                    GROUP BY user_id) l ON l.user_id = u.id \
         WHERE u.id = ANY($1) ORDER BY u.id",
    )
    .bind(&ids)
    .fetch_all(&db)
    .await
    .expect("derived");
    assert_eq!(actual, expect, "点刷后快照必须等于流水派生值");

    // ⑤ 证明点刷**真的写入了**：④ 有假绿风险——若 UPDATE 一行没改，旧快照
    // 恰好等于派生值时断言照样过。把快照故意写错再点刷，只有真正写入才能
    // 纠正回来；同时覆盖 uploaded（④ 只看了 downloaded）。
    sqlx::query(
        "UPDATE users SET uploaded = -7, downloaded = -9 \
                 WHERE id = ANY($1)",
    )
    .bind(&ids)
    .execute(&db)
    .await
    .expect("corrupt on purpose");
    let corrupt: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM users \
         WHERE id = ANY($1) AND (uploaded = -7 OR downloaded = -9)",
    )
    .bind(&ids)
    .fetch_one(&db)
    .await
    .expect("corrupt count");
    assert_eq!(corrupt, 2, "应已把两个用户的快照写错");

    flush_user_snapshots(&db, &touched)
        .await
        .expect("flush must ok");

    let fixed: Vec<(i64, i64, i64)> = sqlx::query_as(
        "SELECT u.id, u.uploaded, u.downloaded FROM users u \
         WHERE id = ANY($1) ORDER BY u.id",
    )
    .bind(&ids)
    .fetch_all(&db)
    .await
    .expect("after fix");
    let want: Vec<(i64, i64, i64)> = sqlx::query_as(
        "SELECT u.id, \
                (COALESCE(b.base_up,0) + COALESCE(l.u,0))::bigint, \
                (COALESCE(b.base_down,0) + COALESCE(l.d,0))::bigint \
         FROM users u \
         LEFT JOIN balance_baseline b ON b.user_id = u.id \
         LEFT JOIN (SELECT user_id, sum(delta_up) u, sum(delta_down) d \
                    FROM traffic_ledger GROUP BY user_id) l \
                ON l.user_id = u.id \
         WHERE u.id = ANY($1) ORDER BY u.id",
    )
    .bind(&ids)
    .fetch_all(&db)
    .await
    .expect("derived both");
    assert_eq!(fixed, want, "点刷必须把写错的快照纠正回流水派生值");
}
