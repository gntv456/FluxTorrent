//! 短讯 / 工单发送的 60 秒限流槽（message_flood）唯一写口。
//!
//! 2026-12-24 审查：旧写法先 SELECT last_sent_at 再在落库后 UPSERT，两处都不在
//! 同一事务；并发请求会在任何 UPSERT 之前都读到旧值全部通过（60 秒防刷被绕过）。
//! 改成事务内原子占槽：INSERT ... ON CONFLICT DO UPDATE ... WHERE 超过 60 秒
//! RETURNING。占槽失败=不发；占槽成功后主记录/工单写入失败则整个事务回滚，
//! 槽一起还给用户（不会白吃 60 秒）。

use sqlx::PgConnection;

/// 原子占用一个发送槽。true = 本次已获得发送资格；false = 60 秒内已发过。
/// 必须与 /messages 或 /contactstaff 的落库同一事务（回滚即释放）。
pub async fn claim_send_slot(
    conn: &mut PgConnection,
    user_id: i64,
) -> Result<bool, sqlx::Error> {
    let got: Option<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar(
        "INSERT INTO message_flood (user_id, last_sent_at) \
         VALUES ($1, clock_timestamp()) \
         ON CONFLICT (user_id) DO UPDATE \
           SET last_sent_at = EXCLUDED.last_sent_at \
         WHERE message_flood.last_sent_at <= \
               clock_timestamp() - interval '60 seconds' \
         RETURNING last_sent_at",
    )
    .bind(user_id)
    .fetch_optional(conn)
    .await?;
    Ok(got.is_some())
}
