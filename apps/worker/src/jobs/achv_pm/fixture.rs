//! `achv_pm` 真库测试的夹具（见 live.rs 的测试用例）。
//!
//! 夹具纪律：自己造一行 user_achievements（测完删）+ 临时改一个 users 列
//! （测完还原），**成败都拆**——拆除函数吞错不 panic，由调用方无条件执行。
//! 拒绝空跑：造不出夹具就 panic。

use chrono::{DateTime, Utc};
use sqlx::PgPool;

/// 夹具用到的成就：指标 `seeding_bytes` 直接读 users 列，不依赖派生表。
///
/// ⚠ 不借现成的达标行：本地库的 0551 计数器表未必回填，读计数器的指标
/// 在本地可能是 0（实测借到的行流水=1、计数器=0 → 选不中）。所以自己造。
pub(super) const FIXTURE_CODE: &str = "seed_vol_100g";

/// 造出来的达标夹具（def_id 按代码从库里查；orig_seeding 测完还原）。
pub(super) struct Fixture {
    pub(super) uid: i64,
    pub(super) def_id: i64,
    pub(super) code: String,
    pub(super) orig_seeding: Option<i64>,
}

pub(super) async fn pool() -> PgPool {
    let url = std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    });
    sqlx::postgres::PgPoolOptions::new()
        .max_connections(2)
        .connect(&url)
        .await
        .expect("连本地库")
}

/// (该用户同 code 的成就通知数, 其中 params 是带 def_code 的 jsonb 对象的数)
pub(super) async fn pm_counts(db: &PgPool, uid: i64, code: &str) -> (i64, i64) {
    sqlx::query_as(
        "SELECT count(*),
                count(*) FILTER (
                    WHERE jsonb_typeof(params) = 'object'
                      AND params ? 'def_code')
         FROM messages
         WHERE receiver_id = $1 AND subject = '成就达成'
           AND params->>'def_code' = $2",
    )
    .bind(uid)
    .bind(code)
    .fetch_one(db)
    .await
    .expect("数通知")
}

/// 建夹具：挑一个「正常状态、此刻没有该成就行、也没有该成就通知」的用户，
/// 把他的 seeding_size 抬到阈值，并补一行 user_achievements。
pub(super) async fn setup(db: &PgPool) -> Fixture {
    let (def_id, threshold): (i64, i64) = sqlx::query_as(
        "SELECT id, threshold FROM achievement_defs WHERE code = $1",
    )
    .bind(FIXTURE_CODE)
    .fetch_one(db)
    .await
    .expect("查成就定义（本地库缺 seed_vol_100g？）");
    let uid: i64 = sqlx::query_scalar(
        "SELECT u.id FROM users u
         WHERE u.status < 2
           AND NOT EXISTS (SELECT 1 FROM user_achievements ua
                           WHERE ua.user_id = u.id AND ua.def_id = $1)
           AND NOT EXISTS (SELECT 1 FROM messages m
                           WHERE m.receiver_id = u.id
                             AND m.subject = '成就达成'
                             AND m.params->>'def_code' = $2)
         ORDER BY u.id DESC LIMIT 1",
    )
    .bind(def_id)
    .bind(FIXTURE_CODE)
    .fetch_one(db)
    .await
    .expect("本地库找不到可造夹具的用户——拒绝空跑");
    let orig_seeding: Option<i64> =
        sqlx::query_scalar("SELECT seeding_size FROM users WHERE id = $1")
            .bind(uid)
            .fetch_one(db)
            .await
            .expect("读原始 seeding_size");
    sqlx::query("UPDATE users SET seeding_size = $2 WHERE id = $1")
        .bind(uid)
        .bind(threshold)
        .execute(db)
        .await
        .expect("抬 seeding_size");
    // 按生产授予路径的形状补行（granted_at 默认 now()）
    sqlx::query(
        "INSERT INTO user_achievements (user_id, def_id, metric_value)
         VALUES ($1, $2, $3)",
    )
    .bind(uid)
    .bind(def_id)
    .bind(threshold)
    .execute(db)
    .await
    .expect("补 user_achievements 行");
    Fixture {
        uid,
        def_id,
        code: FIXTURE_CODE.to_string(),
        orig_seeding,
    }
}

pub(super) async fn granted_at(db: &PgPool, b: &Fixture) -> DateTime<Utc> {
    sqlx::query_scalar(
        "SELECT granted_at FROM user_achievements
         WHERE user_id = $1 AND def_id = $2",
    )
    .bind(b.uid)
    .bind(b.def_id)
    .fetch_one(db)
    .await
    .expect("读 granted_at")
}

/// 把 granted_at 挪到 now() ± offset（参数绑定，不拼 SQL）。
pub(super) async fn shift_granted(db: &PgPool, b: &Fixture, offset: &str) {
    sqlx::query(
        "UPDATE user_achievements SET granted_at = now() + $3::interval
         WHERE user_id = $1 AND def_id = $2",
    )
    .bind(b.uid)
    .bind(b.def_id)
    .bind(offset)
    .execute(db)
    .await
    .expect("改 granted_at");
}

/// 模拟 mark_start 已先于本函数执行（locks.rs 的顺序）：
/// 把 job_status.last_started_at 钉到 now()，返回这个「本轮开始时刻」。
pub(super) async fn pin_round_start(db: &PgPool) -> DateTime<Utc> {
    sqlx::query_scalar(
        "INSERT INTO job_status (job, last_started_at)
         VALUES ('achievement_grant', now())
         ON CONFLICT (job) DO UPDATE SET last_started_at = now()
         RETURNING last_started_at",
    )
    .fetch_one(db)
    .await
    .expect("钉 job_status")
}

/// 无条件拆除夹具：删测试发的通知 + 删造的 user_achievements 行 +
/// 还原 users.seeding_size。吞错不 panic——由调用方在成败两条路径上都执行。
pub(super) async fn teardown(db: &PgPool, b: &Fixture) {
    let _ = sqlx::query(
        "DELETE FROM messages
         WHERE receiver_id = $1 AND subject = '成就达成'
           AND params->>'def_code' = $2",
    )
    .bind(b.uid)
    .bind(&b.code)
    .execute(db)
    .await;
    let _ = sqlx::query(
        "DELETE FROM user_achievements WHERE user_id = $1 AND def_id = $2",
    )
    .bind(b.uid)
    .bind(b.def_id)
    .execute(db)
    .await;
    let _ = sqlx::query("UPDATE users SET seeding_size = $2 WHERE id = $1")
        .bind(b.uid)
        .bind(b.orig_seeding)
        .execute(db)
        .await;
}

/// 拆除后库应回到原样。
pub(super) async fn assert_clean(db: &PgPool, b: &Fixture) {
    assert_eq!(pm_counts(db, b.uid, &b.code).await.0, 0, "收尾：通知应已清");
    let left: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM user_achievements
         WHERE user_id = $1 AND def_id = $2",
    )
    .bind(b.uid)
    .bind(b.def_id)
    .fetch_one(db)
    .await
    .expect("数残留行");
    assert_eq!(left, 0, "收尾：造的 user_achievements 行应已删");
    let seeding: Option<i64> =
        sqlx::query_scalar("SELECT seeding_size FROM users WHERE id = $1")
            .bind(b.uid)
            .fetch_one(db)
            .await
            .expect("读 seeding_size");
    assert_eq!(seeding, b.orig_seeding, "收尾：seeding_size 应已还原");
}
