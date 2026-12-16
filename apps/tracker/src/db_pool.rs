//! tracker 的 PG 连接池装配（2026-12-16 压测后自 main.rs 拆出）。
//!
//! tracker 回源 PG 的只有两类查询：passkey 鉴权（内存缓存 60s 未命中时）与种子
//! 白名单兜底，都很短。池此前硬编码 8 个连接、sqlx 默认取连接超时 30s，在
//! 两个实测场景里成为瓶颈（`docs/ops/capacity-limits.md`）：
//!   · 重启后 passkey 缓存是空的，全站 announce 同时回源 ⇒ 8 个连接排队，
//!     约 55 秒的拒绝窗口；
//!   · 内存撞限额换页时，每次查询都被缺页拖慢 ⇒ 池耗尽 ⇒ 日志里
//!     `sqlx::pool::acquire` 一分钟上万条。
//! 两个值做成环境变量，**缺省与此前完全相同**（不改默认行为）：
//!   `ANN_DB_POOL_MAX`      池上限，缺省 8，范围 [1, 200]
//!   `ANN_DB_ACQUIRE_MS`    取连接等待上限（毫秒），缺省 30000，范围 [100, 60000]

use std::time::Duration;

pub(crate) const DEFAULT_POOL_MAX: u32 = 8;
pub(crate) const DEFAULT_ACQUIRE_MS: u64 = 30_000;

/// 读 `ANN_DB_POOL_MAX`；缺省、非法、越界一律回落到缺省值（不让一个拼错的
/// 环境变量把 tracker 起不来或把 PG 连接数打满）。
pub(crate) fn pool_max_from(v: Option<&str>) -> u32 {
    v.and_then(|s| s.trim().parse::<u32>().ok())
        .filter(|n| (1..=200).contains(n))
        .unwrap_or(DEFAULT_POOL_MAX)
}

/// 读 `ANN_DB_ACQUIRE_MS`，同上。
pub(crate) fn acquire_ms_from(v: Option<&str>) -> u64 {
    v.and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|n| (100..=60_000).contains(n))
        .unwrap_or(DEFAULT_ACQUIRE_MS)
}

pub(crate) fn pool_max() -> u32 {
    pool_max_from(std::env::var("ANN_DB_POOL_MAX").ok().as_deref())
}

pub(crate) fn acquire_ms() -> u64 {
    acquire_ms_from(std::env::var("ANN_DB_ACQUIRE_MS").ok().as_deref())
}

/// 建池。连接失败原样上抛（main 里会打印字面量后 exit 70）。
pub(crate) async fn connect(db_url: &str) -> anyhow::Result<sqlx::PgPool> {
    let (max, ms) = (pool_max(), acquire_ms());
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(max)
        .acquire_timeout(Duration::from_millis(ms))
        .connect(db_url)
        .await?;
    tracing::info!(
        pool_max = max,
        acquire_timeout_ms = ms,
        "tracker PG 连接池就绪（ANN_DB_POOL_MAX / ANN_DB_ACQUIRE_MS）"
    );
    Ok(pool)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_when_unset_or_garbage() {
        assert_eq!(pool_max_from(None), 8);
        assert_eq!(pool_max_from(Some("")), 8);
        assert_eq!(pool_max_from(Some("abc")), 8);
        assert_eq!(pool_max_from(Some("0")), 8, "0 个连接起不了站");
        assert_eq!(pool_max_from(Some("201")), 8, "上限 200，防打满 PG");
        assert_eq!(acquire_ms_from(None), 30_000);
        assert_eq!(acquire_ms_from(Some("x")), 30_000);
        assert_eq!(acquire_ms_from(Some("50")), 30_000, "太快=一抖就拒");
        assert_eq!(acquire_ms_from(Some("60001")), 30_000);
    }

    #[test]
    fn accepts_in_range_and_trims() {
        assert_eq!(pool_max_from(Some("32")), 32);
        assert_eq!(pool_max_from(Some(" 200 ")), 200);
        assert_eq!(pool_max_from(Some("1")), 1);
        assert_eq!(acquire_ms_from(Some("2000")), 2000);
        assert_eq!(acquire_ms_from(Some("60000")), 60_000);
        assert_eq!(acquire_ms_from(Some("100")), 100);
    }
}
