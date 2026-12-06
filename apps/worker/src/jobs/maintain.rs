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
    // 2026-12-06：此前漏调用——函数写好了从未进调度链（见其文档注释）。
    drop_expired_announce_partitions(db).await?;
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
///
/// 2026-12-06 接线（此前零调用——0546 承诺的「超期分区整体 DROP」从未
/// 生效，超期数据一直只靠消费循环的行级 DELETE 清理：主站 autovacuum
/// 已为它跑 196 次、死元组 5.3 万）。随 `ensure_partitions` 每日一轮。
/// 接线时收紧三处（原实现直接上线会出事）：
///   ① DETACH 带锁超时：它要在父表上拿 ACCESS EXCLUSIVE，而本表每秒都有
///      announce 幂等写入；站点 `lock_timeout=0`，排队等锁期间会把后面所有
///      读写一起堵住。改为事务内 `SET LOCAL lock_timeout`，拿不到锁就放弃
///      本轮（只告警，不中断同任务里的其它步骤）。**不能用 CONCURRENTLY**：
///      有默认分区时 PG 直接拒绝（`cannot detach partitions concurrently
///      when a default partition exists`，本地 PG 16 实测）。
///   ② 只处置**名字是合法日期**的分区/孤表：孤儿判定原是「前缀 + 普通表
///      + 不在继承关系」，任何以 announce_seen_ 开头的普通表都会被 DROP。
///   ③ 孤表满 24 小时才 DROP，凭据是 DETACH 时写在**表注释**里的退役时刻
///      （`retired_at=<RFC3339>`）。PG 查不到表的 DETACH 时刻，分区日期
///      也不行——首次启用时可能已有积压多日的过期分区，按日期算它们
///      DETACH 完第二天就直接 DROP，「留一个周期缓冲」落空（真库测试
///      实测抓到）。注释与 DETACH 同事务写入，3 个 worker 实例读到的
///      是同一个值；没有本函数注释的孤表一律不删（宁可留着）。
///
/// 回退：缓冲期内 `ALTER TABLE announce_seen ATTACH PARTITION <名>`
/// 即可原样挂回（DETACH/DROP 都不动数据）。
async fn drop_expired_announce_partitions(db: &PgPool) -> anyhow::Result<()> {
    let today = chrono::Utc::now().date_naive();
    let detach_before = today - chrono::Duration::days(4);
    // relname 形如 announce_seen_20261205 → 上界 = 2026-12-06。
    // 日期判定放在 Rust 侧：名字先过正则（只认 8 位纯数字后缀，见 ②），
    // 再解析成日期比较，解析不了的名字一律不碰。
    let candidates: Vec<(String, bool)> = sqlx::query_as(
        "SELECT c.relname, EXISTS (SELECT 1 FROM pg_inherits i \
                                   WHERE i.inhrelid = c.oid) AS attached \
         FROM pg_class c \
         WHERE c.relname ~ '^announce_seen_[0-9]{8}$' AND c.relkind = 'r'",
    )
    .fetch_all(db)
    .await?;
    for (name, attached) in candidates {
        let Some(dstr) = name.strip_prefix("announce_seen_") else {
            continue;
        };
        let Ok(d) = chrono::NaiveDate::parse_from_str(dstr, "%Y%m%d") else {
            continue;
        };
        let Some(upper) = d.succ_opt() else {
            continue;
        };
        if attached {
            if upper >= detach_before {
                continue;
            }
            // ① 事务 + 锁超时：拿不到锁 2 秒内放弃，不排在锁队列里堵人
            let mut tx = match db.begin().await {
                Ok(t) => t,
                Err(e) => {
                    tracing::warn!(%e, %name, "announce_seen 退役：开事务失败");
                    continue;
                }
            };
            let retired_at = chrono::Utc::now().to_rfc3339();
            let r: Result<(), sqlx::Error> = async {
                sqlx::query("SET LOCAL lock_timeout = '2s'")
                    .execute(&mut *tx)
                    .await?;
                sqlx::query(&format!(
                    "ALTER TABLE announce_seen DETACH PARTITION {}",
                    name
                ))
                .execute(&mut *tx)
                .await?;
                // ③ 退役时刻与 DETACH 同事务落注释（见 ③）
                sqlx::query(&format!(
                    "COMMENT ON TABLE {} IS 'retired_at={retired_at}'",
                    name
                ))
                .execute(&mut *tx)
                .await?;
                tx.commit().await
            }
            .await;
            match r {
                Ok(()) => tracing::info!(
                    %name,
                    "announce_seen 日分区超保留期，DETACH（24 小时后 DROP）"
                ),
                Err(e) => tracing::warn!(
                    %e,
                    %name,
                    "announce_seen 退役：DETACH 未成功（多半是锁超时），下一轮重试"
                ),
            }
        } else {
            // ③ 只有带本函数注释、且退役满 24 小时的孤表才 DROP
            let due: Option<String> = sqlx::query_scalar(&format!(
                "SELECT obj_description('{name}'::regclass) \
                 WHERE obj_description('{name}'::regclass) \
                       ~ '^retired_at=[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}T' \
                   AND substring(obj_description('{name}'::regclass) \
                                from 'retired_at=(.*)$')::timestamptz \
                       < now() - interval '24 hours'"
            ))
            .fetch_optional(db)
            .await
            .ok()
            .flatten();
            if due.is_none() {
                continue;
            }
            sqlx::query(&format!("DROP TABLE IF EXISTS {}", name))
                .execute(db)
                .await?;
            tracing::info!(%name, "已 DROP announce_seen 过期日分区（退役满 24 小时）");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests;
