//! `drop_expired_announce_partitions` 的真库测试（`#[ignore]` 门控，CI 无库）：
//! `cargo test --bin flux-worker announce_partition_ -- --ignored --nocapture`
//!
//! 这个函数会 DROP 表，所以每个断言都对着「写错了会怎样」设计：
//! 没到线的不许动（误删在线数据）、到线的必须离线且数据还在（否则等于
//! 直接删）、孤表退役满 24 小时才删、无注释的孤表与名字像分区的普通表
//! 绝不碰。
//!
//! 主体用 `Result` 而不是 `assert!`：断言失败以 `Err` 返回而不是 panic，
//! 外层才能保证「无论成败都清理本测试造的表」，不在库里留分区。

use anyhow::{ensure, Context, Result};

use super::*;

fn db_url() -> String {
    std::env::var("DATABASE_URL").unwrap_or_else(|_| {
        "postgres://flux:flux@127.0.0.1:5432/fluxtorrent".into()
    })
}

/// 本地库须已应用 0546（announce_seen 为分区表）。
async fn require_partitioned() -> sqlx::PgPool {
    let db = sqlx::postgres::PgPoolOptions::new()
        .max_connections(4)
        .connect(&db_url())
        .await
        .expect("连本地库（DATABASE_URL 或默认 127.0.0.1:5432）");
    let partitioned: bool = sqlx::query_scalar(
        "SELECT relkind = 'p' FROM pg_class WHERE relname = 'announce_seen'",
    )
    .fetch_one(&db)
    .await
    .expect("announce_seen 存在");
    assert!(partitioned, "本地库未应用 0546，本测试无意义");
    db
}

/// 表名 → (是否存在, 是否仍挂在父表上, 行数)
async fn probe(db: &sqlx::PgPool, name: &str) -> Result<(bool, bool, i64)> {
    let attached: Option<bool> = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pg_inherits i JOIN pg_class c \
                       ON c.oid = i.inhrelid WHERE c.relname = $1)",
    )
    .bind(name)
    .fetch_one(db)
    .await
    .ok()
    .flatten();
    let rows: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM {name}"))
        .fetch_one(db)
        .await
        .unwrap_or(-1);
    Ok((rows >= 0, attached.unwrap_or(false), rows.max(0)))
}

async fn cleanup(names: &[&str]) {
    let Ok(db) = sqlx::postgres::PgPool::connect(&db_url()).await else {
        return;
    };
    for n in names {
        let _ = sqlx::query(&format!("DROP TABLE IF EXISTS {n} CASCADE"))
            .execute(&db)
            .await;
    }
}

async fn make_partition(
    db: &sqlx::PgPool,
    name: &str,
    d: chrono::NaiveDate,
) -> Result<()> {
    sqlx::query(&format!(
        "CREATE TABLE {name} PARTITION OF announce_seen \
         FOR VALUES FROM ('{}') TO ('{}')",
        d.format("%Y-%m-%d"),
        (d + chrono::Duration::days(1)).format("%Y-%m-%d")
    ))
    .execute(db)
    .await
    .with_context(|| format!("建分区 {name}"))?;
    sqlx::query(&format!(
        "INSERT INTO {name} (event_id, user_id, seen_at) \
         VALUES ('rt-{name}', 1, '{} 12:00+00')",
        d.format("%Y-%m-%d")
    ))
    .execute(db)
    .await
    .with_context(|| format!("往 {name} 写一行"))?;
    Ok(())
}

/// 三张分区（各带一行）+ 一张「名字像分区但不是日期」的普通表：
///   - 过期：上界 = 今日-8（刚过 DETACH 线）
///   - 很旧：上界 = 今日-38（积压多日——首次启用时的真实形态）
///   - 新鲜：上界 = 今日+31 → 完全不动
///   - 诱饵：announce_seen_backup 普通表 → 任何一轮都不许被 DROP
/// 期望：两张过期的第一轮 DETACH（数据保留 + 带退役注释）；紧接着再跑
/// 一轮都不许 DROP（24 小时缓冲对积压分区同样成立）；把退役时刻拨到
/// 25 小时前的那张才被 DROP；无注释的孤表、诱饵、新鲜分区全程不动。
#[tokio::test]
#[ignore]
async fn announce_partition_retire_respects_lines_and_spares_decoy() {
    let db = require_partitioned().await;
    let today = chrono::Utc::now().date_naive();
    let day = |n: i64| {
        (today + chrono::Duration::days(n))
            .format("%Y%m%d")
            .to_string()
    };
    let old = format!("announce_seen_{}", day(-8));
    let very_old = format!("announce_seen_{}", day(-38));
    let fresh = format!("announce_seen_{}", day(30));
    let stale = format!("announce_seen_{}", day(-60));
    let decoy = "announce_seen_backup";
    let names = [
        old.as_str(),
        very_old.as_str(),
        fresh.as_str(),
        stale.as_str(),
        decoy,
    ];
    cleanup(&names).await;
    let r =
        retire_body(&db, &old, &very_old, &fresh, &stale, decoy, today).await;
    cleanup(&names).await;
    r.expect("测试主体失败（库里已清理）");
}

async fn retire_body(
    db: &sqlx::PgPool,
    old: &str,
    very_old: &str,
    fresh: &str,
    stale: &str,
    decoy: &str,
    today: chrono::NaiveDate,
) -> Result<()> {
    make_partition(db, old, today - chrono::Duration::days(8)).await?;
    make_partition(db, very_old, today - chrono::Duration::days(38)).await?;
    make_partition(db, fresh, today + chrono::Duration::days(30)).await?;
    sqlx::query(&format!("CREATE TABLE {decoy} (x int)"))
        .execute(db)
        .await
        .context("建诱饵表")?;

    // 造数确认（防空跑）：三张都在线、各有 1 行
    for name in [old, very_old, fresh] {
        let (e, a, r) = probe(db, name).await?;
        ensure!(
            e && a && r == 1,
            "{name} 造数不完整：存在={e} 在线={a} 行={r}"
        );
    }

    // ── 第一轮：两张过期的都 DETACH（数据保留、带上退役注释），其余不动 ──
    drop_expired_announce_partitions(db).await?;

    let (_, a, r) = probe(db, fresh).await?;
    ensure!(a && r == 1, "未到线的新鲜分区不许被动");
    for name in [old, very_old] {
        let (e, a, r) = probe(db, name).await?;
        ensure!(!a, "{name} 第一轮应被 DETACH");
        ensure!(e && r == 1, "DETACH 不是删数据：孤表与数据必须保留");
        let cmt: Option<String> = sqlx::query_scalar(&format!(
            "SELECT obj_description('{name}'::regclass)"
        ))
        .fetch_one(db)
        .await
        .ok()
        .flatten();
        ensure!(
            cmt.as_deref().is_some_and(|c| c.starts_with("retired_at=")),
            "{name} DETACH 后必须带退役注释，实际 {cmt:?}"
        );
    }
    ensure!(probe(db, decoy).await?.0, "诱饵表第一轮不许被 DROP");

    // ── 第二轮（紧接着跑，模拟同日 manual 重复触发）：24 小时缓冲未满，
    //    两张孤表——包括早已积压多日的 very_old——都不许 DROP ──
    drop_expired_announce_partitions(db).await?;

    let (e, a, r) = probe(db, fresh).await?;
    ensure!(e && a && r == 1, "第二轮新鲜分区仍不许被动");
    for name in [old, very_old] {
        let (e, a, r) = probe(db, name).await?;
        ensure!(
            e && !a && r == 1,
            "{name}：退役未满 24 小时不许 DROP（积压多日的分区同样要留缓冲）"
        );
    }
    ensure!(probe(db, decoy).await?.0, "诱饵表第二轮不许被 DROP");

    // ── very_old 的退役时刻拨回 25 小时前 → 满缓冲，应被 DROP ──
    let past = (chrono::Utc::now() - chrono::Duration::hours(25)).to_rfc3339();
    sqlx::query(&format!(
        "COMMENT ON TABLE {very_old} IS 'retired_at={past}'"
    ))
    .execute(db)
    .await
    .context("回拨退役时刻")?;
    // 无注释的孤表（别的途径留下的同名形态普通表）
    sqlx::query(&format!(
        "CREATE TABLE {stale} (event_id text NOT NULL, \
         user_id bigint NOT NULL, seen_at timestamptz NOT NULL DEFAULT now())"
    ))
    .execute(db)
    .await
    .context("建无注释孤表")?;

    drop_expired_announce_partitions(db).await?;

    ensure!(
        !probe(db, very_old).await?.0,
        "退役满 24 小时的孤表应被 DROP"
    );
    let (e, a, r) = probe(db, old).await?;
    ensure!(e && !a && r == 1, "未满 24 小时的孤表应保持原样");
    ensure!(probe(db, stale).await?.0, "没有本函数注释的孤表不许被 DROP");
    let (e, a, r) = probe(db, fresh).await?;
    ensure!(e && a && r == 1, "新鲜分区始终不许被动");
    ensure!(probe(db, decoy).await?.0, "诱饵表始终不许被 DROP");
    Ok(())
}

/// 锁被占时 DETACH 必须在超时内放弃、不抛错中断整个任务、不删任何东西；
/// 锁释放后下一轮成功。
#[tokio::test]
#[ignore]
async fn announce_partition_retire_gives_up_when_locked() {
    let db = require_partitioned().await;
    let today = chrono::Utc::now().date_naive();
    let name = format!(
        "announce_seen_{}",
        (today - chrono::Duration::days(10)).format("%Y%m%d")
    );
    cleanup(&[name.as_str()]).await;
    let r = locked_body(&db, &name, today).await;
    cleanup(&[name.as_str()]).await;
    r.expect("测试主体失败（库里已清理）");
}

async fn locked_body(
    db: &sqlx::PgPool,
    name: &str,
    today: chrono::NaiveDate,
) -> Result<()> {
    make_partition(db, name, today - chrono::Duration::days(10)).await?;

    // 另一条连接持有会与 ACCESS EXCLUSIVE 冲突的锁
    let mut holder = db.begin().await?;
    sqlx::query(&format!("SELECT count(*) FROM {name}"))
        .fetch_one(&mut *holder)
        .await?;

    let t0 = std::time::Instant::now();
    let r = drop_expired_announce_partitions(db).await;
    let elapsed = t0.elapsed();
    ensure!(r.is_ok(), "锁超时只告警，不许让整个任务失败：{:?}", r.err());
    ensure!(
        elapsed < std::time::Duration::from_secs(8),
        "拿不到锁须在超时内放弃，实际 {elapsed:?}"
    );
    ensure!(probe(db, name).await?.1, "没拿到锁时分区应原样保留");

    holder.rollback().await?;
    drop_expired_announce_partitions(db).await?;
    let (e, attached, _) = probe(db, name).await?;
    ensure!(e && !attached, "锁释放后下一轮应成功 DETACH");
    Ok(())
}
