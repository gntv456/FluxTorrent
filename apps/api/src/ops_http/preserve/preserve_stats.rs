//! 保种区统计六格（2026-11-29 从 preserve.rs 拆出守行数门）：
//! 保种中/延续中/官方保种/普通保种/今日新增/今日移出。
//! 六格一律 `map_err` 出声：插值拼出来的 SQL 写错不许演成「0 个要救的种」。

use sqlx::PgPool;

use super::{LISTED, SITE_TODAY};

pub(super) struct PreserveStats {
    pub(super) preserving: i64,
    pub(super) official: i64,
    pub(super) continued: i64,
    pub(super) today_in: i64,
    pub(super) today_out: i64,
}

/// 四格一次扫出（保种中/已移出/今日新增/今日移出）
const FOUR_SQL: &str = "SELECT \
        (SELECT count(*) FROM seed_preserve sp {l1} \
           WHERE sp.exited_at IS NULL), \
        (SELECT count(*) FROM seed_preserve sp {l2} \
           WHERE sp.exited_at IS NOT NULL), \
        (SELECT count(*) FROM seed_preserve sp {l3} \
           WHERE sp.claimed_at > {t1}), \
        (SELECT count(*) FROM seed_preserve sp {l4} \
           WHERE sp.exited_at > {t2})";

const OFFICIAL_SQL: &str = "SELECT count(*) FROM seed_preserve sp {l} \
     WHERE sp.exited_at IS NULL AND t.official_tag";

/// 延续中 = 已被认领且仍在保种区（此前硬编码 0 永远显示 0）
const CONTINUED_SQL: &str = "SELECT count(*) FROM seed_preserve sp {l} \
     WHERE sp.exited_at IS NULL AND sp.claimed_by IS NOT NULL";

pub(super) async fn stats(db: &PgPool) -> Result<PreserveStats, sqlx::Error> {
    // 常量模板用 replace 填占位（format! 宏要字面量；这些模板无用户输入，
    // 纯内部常量替换无注入面）
    let four = FOUR_SQL
        .replace("{l1}", LISTED)
        .replace("{l2}", LISTED)
        .replace("{l3}", LISTED)
        .replace("{t1}", SITE_TODAY)
        .replace("{l4}", LISTED)
        .replace("{t2}", SITE_TODAY);
    let (preserving, _exited, today_in, today_out): (i64, i64, i64, i64) =
        sqlx::query_as(&four).fetch_one(db).await?;
    let official =
        sqlx::query_scalar::<_, i64>(&OFFICIAL_SQL.replace("{l}", LISTED))
            .fetch_one(db)
            .await?;
    let continued =
        sqlx::query_scalar::<_, i64>(&CONTINUED_SQL.replace("{l}", LISTED))
            .fetch_one(db)
            .await?;
    Ok(PreserveStats {
        preserving,
        official,
        continued,
        today_in,
        today_out,
    })
}
