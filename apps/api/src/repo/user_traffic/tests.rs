//! 清空流量并发/锁序测试（DB 级 `#[ignore]`，本地有库可跑）：
//! `cargo test -p flux-api repo::user_traffic -- --ignored --test-threads=1`

use super::{Repo, USER_FLUSH_LOCK};
use sqlx::PgPool;

const TAG: &str = "__traffic_clear_t";

/// 静态锁键校验（无需数据库）：API 与 worker 必须锁同一个 advisory key。
#[test]
fn lock_key_is_the_worker_announce_flush_key() {
    assert_eq!(USER_FLUSH_LOCK, "announce:user_flush");
    let worker: &str = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../worker/src/jobs/announce_flush.rs"
    ));
    assert!(worker
        .contains("const USER_FLUSH_LOCK: &str = \"announce:user_flush\";"));
}

async fn pool() -> PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:_YLzbU1D8ktsL0Kz4NSqycqRkgrbhW5r\
         @127.0.0.1:5432/fluxtorrent"
            .into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(4)
        .connect(&url)
        .await
        .expect("连不上测试库")
}

async fn cleanup(db: &PgPool) {
    let pat = format!("{TAG}%");
    for q in [
        "DELETE FROM traffic_ledger WHERE user_id IN \
           (SELECT id FROM users WHERE username LIKE $1)",
        "DELETE FROM balance_baseline WHERE user_id IN \
           (SELECT id FROM users WHERE username LIKE $1)",
        "DELETE FROM users WHERE username LIKE $1",
    ] {
        sqlx::query(q)
            .bind(&pat)
            .execute(db)
            .await
            .expect("cleanup");
    }
}

async fn mk_user(db: &PgPool, amount: i64) -> i64 {
    cleanup(db).await;
    let name = format!(
        "{TAG}{}{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis()
    );
    let uid: i64 = sqlx::query_scalar(
        "INSERT INTO users (username, email, pass_hash, passkey, status, \
                              uploaded, downloaded) \
         VALUES ($1, $1 || '@dbt.invalid', 'x', \
                 gen_random_uuid()::text::char(32), 0, $2, 0) RETURNING id",
    )
    .bind(&name)
    .bind(amount)
    .fetch_one(db)
    .await
    .expect("建测试用户");
    sqlx::query(
        "INSERT INTO balance_baseline \
           (user_id, base_up, base_down, base_spark, base_seed_secs, through) \
         VALUES ($1, $2, 0, 0, 0, now())",
    )
    .bind(uid)
    .bind(amount)
    .execute(db)
    .await
    .expect("建流量基线");
    uid
}

fn repo_of(db: &PgPool) -> Repo {
    Repo {
        db: db.clone(),
        read_db: db.clone(),
    }
}

/// 两个真实连接同时 clear：第二个必须等咨询锁，看到第一个已归零的权威值，
/// 不得再写一条 -amount 流水。修复前两边各写 -5000，SUM 变 -10000。
#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn concurrent_clear_subtracts_only_once() {
    let db = pool().await;
    let uid = mk_user(&db, 5000).await;
    let repo = repo_of(&db);
    let (a, b) = tokio::join!(
        repo.clear_user_traffic(uid, true, false, 1, "test-clear"),
        repo.clear_user_traffic(uid, true, false, 1, "test-clear"),
    );
    let a = a.expect("first clear");
    let b = b.expect("second clear");
    assert_eq!(a.cleared_uploaded + b.cleared_uploaded, 5000);
    let ledger: i64 = sqlx::query_scalar(
        "SELECT COALESCE(sum(delta_up), 0)::bigint FROM traffic_ledger \
         WHERE user_id = $1 AND reason = 'test-clear'",
    )
    .bind(uid)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(ledger, -5000, "只能有一条 -原权威值的流水");
    let uploaded: i64 =
        sqlx::query_scalar("SELECT uploaded FROM users WHERE id = $1")
            .bind(uid)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(uploaded, 0);
    cleanup(&db).await;
}

/// 另一事务持有 worker 点刷/对账的同一把 advisory lock 时，clear 必须等它
/// 释放，不能拿旧快照越过；释放后 clear 读到的仍是当次提交后的权威值。
#[tokio::test]
#[ignore = "DB 级测试：CI 无库；本地 cargo test ... -- --ignored 实连跑"]
async fn clear_waits_for_worker_flush_lock() {
    let db = pool().await;
    let uid = mk_user(&db, 5000).await;
    let repo = repo_of(&db);
    let mut holder = db.begin().await.unwrap();
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(USER_FLUSH_LOCK)
        .execute(&mut *holder)
        .await
        .unwrap();
    // 模拟 worker 持锁期间推进权威值（只改 baseline，不碰 users 行锁）。
    sqlx::query(
        "UPDATE balance_baseline SET base_up = 6000 WHERE user_id = $1",
    )
    .bind(uid)
    .execute(&mut *holder)
    .await
    .unwrap();
    let pending = repo.clear_user_traffic(uid, true, false, 1, "test-lock");
    tokio::pin!(pending);
    let finished = tokio::select! {
        _ = &mut pending => true,
        _ = tokio::time::sleep(std::time::Duration::from_millis(100)) => false,
    };
    assert!(!finished, "持锁期间 clear 不得完成");
    holder.commit().await.unwrap();
    let done = pending.await.expect("now clear");
    // 必须等 worker 提交后才能读到新的权威值 6000；若越过锁拿旧值，
    // 这里会看到 5000 或非 0 的最终 uploaded。
    assert_eq!(done.cleared_uploaded, 6000);
    let uploaded: i64 =
        sqlx::query_scalar("SELECT uploaded FROM users WHERE id = $1")
            .bind(uid)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(uploaded, 0);
    cleanup(&db).await;
}
