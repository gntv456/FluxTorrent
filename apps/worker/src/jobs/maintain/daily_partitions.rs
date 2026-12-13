//! announce_seen 日分区预建（0546）。从 maintain.rs 拆出（行数门禁）。
//!
//! 该表写入速率 ~9.8 万行/小时、保留窗 3 天——此前 DELETE+autovacuum 模式
//! 累计清了 7600 万行死元组；改 DROP PARTITION 后清理零成本。
//!
//! 2026-12-12 重写（主站实测：自 12-07 起一个日分区都没建出来，930 万行全落
//! default 分区）。两处根因：
//! ① 旧实现只建 [今日, +1]，而 default 分区里**已经有今天的行** ⇒ 建今日分区
//!    必被拒（SQLSTATE 23514 `updated partition constraint for the default
//!    partition would be violated`）。日分区一旦断更一天，之后就永远建不回来。
//! ② 旧的容错用错误**文本**匹配（`is not a partitioned table`），而真实文本是
//!    `"announce_seen" is not partitioned`——永远匹配不到；真正会发生的 23514
//!    又没处理。现按 SQLSTATE 判。
//!
//! PG 的拒绝条件（本地 PG 16 实测）：default 里**有行落在要建的那个范围内**。
//! 注意是按范围判、不是按「有没有更晚的行」判——default 里有 12-09 和 12-14
//! 的行而 12-13 当天空着时，建 12-13 是**成功**的。所以判据是「那一天在
//! default 里有没有数据」，用 `DISTINCT (seen_at AT TIME ZONE 'UTC')::date`
//! 取有数据的日期集合（保留窗 3 天 ⇒ 至多四五个值），逐日比对。
//!
//! default 里已有的行不动（它们在 3 天保留窗内，由消费循环的 DELETE 照常
//! 清理，几天后自然消化完）；不做「把行从 default 搬回日分区」——那要拿父表
//! ACCESS EXCLUSIVE，会堵住每秒几十次的 announce 幂等写入。
//!
//! 锁：CREATE … PARTITION OF 要对父表拿 ACCESS EXCLUSIVE。本表持续有写入，
//! 而 `lock_timeout=0` 的站点上它一旦排在某个长事务后面，后面所有 announce
//! 都会堵在它后面。所以每个分区单独事务 + `SET LOCAL lock_timeout`，2 秒
//! 拿不到就放弃本轮（明天再试），绝不排队。
//!
//! 表尚未迁移（0546 未应用，42P17）时静默跳过，不阻塞其他分区维护。

use chrono::NaiveDate;
use sqlx::PgPool;

// 码值均在本地 PG 16 实测：
//   42P17 = 父表不是分区表；23514 = 与 default 现有行重叠；55P03 = lock_timeout
const NOT_PARTITIONED: &str = "42P17";
const OVERLAPS_DEFAULT: &str = "23514";
const LOCK_TIMEOUT: &str = "55P03";

/// 某一天能不能建分区 = default 分区在「那一天（UTC）」没有数据。
///
/// `busy_days` 是 default 里有数据的 UTC 日期集合，由调用方从库里取。
/// 语义与 PG 的拒绝条件一致：范围内有行才拒，范围外有再晚的行也不拒。
pub(super) fn day_is_free(day: NaiveDate, busy_days: &[NaiveDate]) -> bool {
    !busy_days.contains(&day)
}

pub(super) async fn ensure_daily_partitions(db: &PgPool) -> anyhow::Result<()> {
    // 分区名按 **UTC 日** 切（与 0546 迁移、退役判定同口径），所以这里也取
    // UTC：seen_at 是 timestamptz，`AT TIME ZONE 'UTC'` 得到 UTC 的墙钟日期。
    // 只读 default：已挂上的日分区范围彼此不重叠，不会挡住新分区。
    // 0546 未应用时没有 default 分区（42P01）：按「无数据」继续往下走，
    // 真正建分区时会报 42P17，由那里的分支统一处理「表尚未分区」。
    let busy_days: Vec<NaiveDate> = sqlx::query_scalar(
        "SELECT DISTINCT (seen_at AT TIME ZONE 'UTC')::date \
         FROM announce_seen_default",
    )
    .fetch_all(db)
    .await
    .or_else(|e| {
        let no_relation = e
            .as_database_error()
            .and_then(|d| d.code())
            .is_some_and(|c| c == "42P01");
        if no_relation {
            Ok(Vec::new())
        } else {
            Err(e)
        }
    })?;
    let today = chrono::Utc::now().date_naive();
    let mut attempted = 0u32;
    let mut created = 0u32;
    // 预建 [明日, +2 日]：跨午夜安全，也给「今天这次没建成」留重试余量。
    // 今天不在候选里——它的行已经在 default 里，建了必被拒。
    for i in 1..3i64 {
        let d = today + chrono::Duration::days(i);
        // 那一天在 default 里已有数据 ⇒ 建了必被拒，跳过（不计数、不报警）
        if !day_is_free(d, &busy_days) {
            continue;
        }
        let nd = d + chrono::Duration::days(1);
        let sql = format!(
            "CREATE TABLE IF NOT EXISTS announce_seen_{} PARTITION OF \
             announce_seen FOR VALUES FROM ('{}') TO ('{}')",
            d.format("%Y%m%d"),
            d.format("%Y-%m-%d"),
            nd.format("%Y-%m-%d")
        );
        let mut tx = db.begin().await?;
        sqlx::query("SET LOCAL lock_timeout = '2s'")
            .execute(&mut *tx)
            .await?;
        attempted += 1;
        match sqlx::query(&sql).execute(&mut *tx).await {
            Ok(_) => {
                tx.commit().await?;
                created += 1;
            }
            Err(e) => {
                // 不 commit ⇒ 事务 drop 时回滚，CREATE 不会留下半成品
                let code = e
                    .as_database_error()
                    .and_then(|d| d.code())
                    .map(|c| c.to_string());
                match code.as_deref() {
                    Some(NOT_PARTITIONED) => {
                        // 0546 未应用：整张表都还没分区，后面也不用试了
                        return Ok(());
                    }
                    Some(OVERLAPS_DEFAULT) => {
                        // 已被 busy_days 挡住；真发生说明读完之后 default 又写进了
                        // 那一天的行（时钟回拨之类），跳过——不算失败。
                        tracing::debug!(
                            %e,
                            "announce_seen 日分区与 default 现有行重叠，跳过"
                        );
                    }
                    Some(LOCK_TIMEOUT) => {
                        // 父表正忙：放弃本轮，下一轮日任务再试
                        tracing::warn!(
                            part = %d.format("%Y%m%d"),
                            "announce_seen 日分区建表等锁超时（父表正忙），本轮跳过"
                        );
                    }
                    _ => return Err(e.into()),
                }
            }
        }
    }
    // created < attempted 只可能是锁超时；出声让人能查，但不算任务失败
    //（分区晚一天建出来不影响正确性，default 兜底）。
    if created < attempted {
        tracing::warn!(
            created,
            attempted,
            "announce_seen 日分区部分未建成（见上方原因）"
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests;
