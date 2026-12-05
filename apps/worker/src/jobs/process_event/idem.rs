//! announce 幂等行（0546 日分区表）：event_id → 恰好入账一次的判据。
//!
//! ⚠️ seen_at 必须由 event_id **确定性推导**（2026-12-05 复查修正）：
//! 分区表主键是 (event_id, seen_at)。初版 INSERT 不带 seen_at、走列默认
//! `now()`——PEL 回收/重投时 now() 必然不同、撞不上主键，同一事件被
//! 入账两次（上传下载量与做种时长翻倍）。event_id 是 Redis 流 id
//! `<毫秒>-<序号>`，取毫秒即事件真实发生时刻；重放得到同一 seen_at。
//! 顺带：积压重放的事件按真实发生日分区，而不是按消费日。

/// event_id → 发生时刻（毫秒）。形态不符返回 None。
pub(super) fn event_millis(event_id: &str) -> Option<i64> {
    event_id.split('-').next()?.parse::<i64>().ok()
}

/// 写幂等行：返回 true = 首次（继续入账），false = 重放或 event_id 形态
/// 不符（跳过入账；形态不符不写脏行，由 debug 日志定位）。
pub(super) async fn mark_seen(
    tx: &mut sqlx::PgConnection,
    event_id: &str,
    user: i64,
) -> anyhow::Result<bool> {
    let Some(ms) = event_millis(event_id) else {
        tracing::debug!(event_id, "event_id 形态不符，按重复事件跳过");
        return Ok(false);
    };
    let fresh = sqlx::query(
        "INSERT INTO announce_seen (event_id, user_id, seen_at) \
         VALUES ($1, $2, to_timestamp($3::numeric / 1000)) \
         ON CONFLICT (event_id, seen_at) DO NOTHING",
    )
    .bind(event_id)
    .bind(user)
    .bind(ms)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    Ok(fresh > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Redis 流 id `<毫秒>-<序号>`：取毫秒，同一 id 重放得同一时刻
    #[test]
    fn event_millis_is_deterministic() {
        assert_eq!(event_millis("1796456707287-0"), Some(1_796_456_707_287));
        assert_eq!(event_millis("1796456707287-12"), Some(1_796_456_707_287));
        assert_eq!(
            event_millis("1796456707287-0"),
            event_millis("1796456707287-0")
        );
    }

    /// 形态不符不 panic、返回 None
    #[test]
    fn event_millis_rejects_malformed() {
        assert_eq!(event_millis(""), None);
        assert_eq!(event_millis("abc-0"), None);
        assert_eq!(event_millis("-"), None);
    }
}
