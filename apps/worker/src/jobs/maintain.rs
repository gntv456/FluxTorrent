//! 分区维护/休眠标记/运行日志清理。
//! 从 jobs.rs 按域拆出。

use chrono::Datelike;
use sqlx::PgPool;

/// 运行日志保留期（0218 G6）：14 天 + 20 万行硬顶（取严，防告警风暴撑爆库）。
/// 小时级跑；DELETE 走 ts 索引与主键，代价可忽略。
pub(crate) async fn purge_runtime_logs(db: &PgPool) -> anyhow::Result<u64> {
    let a = sqlx::query(
        "DELETE FROM runtime_logs WHERE ts < now() - interval '14 days'",
    )
    .execute(db)
    .await?
    .rows_affected();
    let b = sqlx::query(
        "DELETE FROM runtime_logs WHERE id < \
         (SELECT COALESCE(max(id), 0) FROM runtime_logs) - 200000",
    )
    .execute(db)
    .await?
    .rows_affected();
    Ok(a + b)
}

/// P0-2 分区预建：为三张 RANGE 流水表预建 [当月, +2 月] 的月分区（每日一次，IF NOT EXISTS 幂等）。
/// 存量拆分见迁移 0070；没有本 job 时数据会持续落 default 分区导致裁剪失效。
/// 0230 G31-D4：同时按 site_settings.ledger_retain_months（0=永久，缺省）
/// 处置过期分区——先 DETACH（查询立即不再命中、瞬间完成），被 DETACH 的
/// 孤表下一个周期再 DROP（给误配窗口留缓冲）。
pub async fn ensure_partitions(db: &PgPool) -> anyhow::Result<()> {
    let now_site = chrono::Utc::now() + chrono::Duration::hours(8);
    let first_of_month = now_site.date_naive().with_day(1).unwrap();
    let tables = [
        ("traffic_ledger", "window_start"),
        ("spark_ledger", "created_at"),
    ];
    for i in 0..3i32 {
        let start = first_of_month
            .checked_add_months(chrono::Months::new(i as u32))
            .unwrap_or(first_of_month);
        let end = start
            .checked_add_months(chrono::Months::new(1))
            .unwrap_or(start);
        // posts（论坛正文）分区预建保留（不预建新帖会落 default），但绝不进
        // 归档清单——它是业务数据不是流水
        let mut all: Vec<&str> = tables.iter().map(|(t, _)| *t).collect();
        all.push("posts");
        for tbl in all {
            let name = format!("{}_{}", tbl, start.format("%Y_%m"));
            sqlx::query(&format!(
                "CREATE TABLE IF NOT EXISTS {} PARTITION OF {} \
                 FOR VALUES FROM ('{}') TO ('{}')",
                name,
                tbl,
                start.format("%Y-%m-%d"),
                end.format("%Y-%m-%d")
            ))
            .execute(db)
            .await?;
        }
    }
    ensure_daily_partitions(db).await?;
    super::partition_retire::drop_expired_partitions(db).await?;
    Ok(())
}

/// announce_seen 日分区预建（0546，2026-12-04 性能巡检 P1-5）：
/// [今日, +1 日] 两块（跨午夜安全；IF NOT EXISTS 幂等）。
/// 该表写入速率 ~9.8 万行/小时、保留窗 3 天——此前 DELETE+autovacuum
/// 模式累计清了 7600 万行死元组；改 DROP PARTITION 后清理零成本。
/// 表尚未迁移（0546 未应用）时静默跳过，不阻塞其他分区维护。
async fn ensure_daily_partitions(db: &PgPool) -> anyhow::Result<()> {
    let today = chrono::Utc::now().date_naive();
    for i in 0..2i64 {
        let d = today + chrono::Duration::days(i);
        let nd = d + chrono::Duration::days(1);
        let sql = format!(
            "CREATE TABLE IF NOT EXISTS announce_seen_{} PARTITION OF \
             announce_seen FOR VALUES FROM ('{}') TO ('{}')",
            d.format("%Y%m%d"),
            d.format("%Y-%m-%d"),
            nd.format("%Y-%m-%d")
        );
        sqlx::query(&sql).execute(db).await.or_else(|e| {
            // 42P17 / 42710 类＝父表还是旧非分区形态（0546 未应用）：跳过
            let s = format!("{e}");
            if s.contains("is not a partitioned table")
                || s.contains("already exists")
            {
                Ok(sqlx::postgres::PgQueryResult::default())
            } else {
                Err(e)
            }
        })?;
    }
    Ok(())
}

/// announce_seen 日分区处置（0546）：上界早于 now()-4 天的分区 DETACH，
/// 孤表 DROP。保留窗 3 天 +1 天缓冲（消费循环内的 DELETE 兜底仍在，
/// 双通道并行：分区裁大块、DELETE 兜住跨分区碎片）。
/// 与流水表不同：本表是幂等键表不是余额权威，DETACH 前无需基线聚合。
async fn drop_expired_announce_partitions(db: &PgPool) -> anyhow::Result<()> {
    let cutoff = chrono::Utc::now().date_naive() - chrono::Duration::days(4);
    let parts: Vec<(String,)> = sqlx::query_as(
        "SELECT c.relname FROM pg_class c \
         JOIN pg_inherits i ON i.inhrelid = c.oid \
         JOIN pg_class p ON p.oid = i.inhparent \
         WHERE p.relname = 'announce_seen'
         AND c.relname LIKE 'announce_seen\\_%'",
    )
    .fetch_all(db)
    .await?;
    for (name,) in parts {
        // relname 形如 announce_seen_20261205 → 上界 = 2026-12-06
        let Some(dstr) = name.strip_prefix("announce_seen_") else {
            continue;
        };
        let Ok(d) = chrono::NaiveDate::parse_from_str(dstr, "%Y%m%d") else {
            continue;
        };
        let Some(upper) = d.succ_opt() else {
            continue;
        };
        if upper < cutoff {
            sqlx::query(&format!(
                "ALTER TABLE announce_seen DETACH PARTITION {}",
                name
            ))
            .execute(db)
            .await?;
            tracing::info!(%name, "announce_seen 日分区超保留期，DETACH（下轮 DROP）");
        }
    }
    // 上轮 DETACH 的孤表：DROP
    let orphans: Vec<(String,)> = sqlx::query_as(
        "SELECT relname FROM pg_class \
         WHERE relname LIKE 'announce_seen\\_%' AND relkind = 'r' \
           AND NOT EXISTS (SELECT 1 FROM pg_inherits
                WHERE inhrelid = pg_class.oid) \
           AND relname <> 'announce_seen_default'",
    )
    .fetch_all(db)
    .await?;
    for (name,) in orphans {
        sqlx::query(&format!("DROP TABLE IF EXISTS {}", name))
            .execute(db)
            .await?;
        tracing::info!(%name, "已 DROP announce_seen 过期日分区");
    }
    Ok(())
}
