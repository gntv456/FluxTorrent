//! staffmessages 列表读（咨询工作台 / 系统告警 / 工单 + 同过滤 total）。
//! 从 repo/staff_ticket.rs 拆出守 300 行门禁（IA v2.2）：那件是写口，
//! 这件是读口——`X-Total-Count` 与 rows 同 WHERE，保证 total ≥ rows.len()。
//! 行结构随 SQL 住这里（FRAME §2：H 层不定义 sqlx 行）。

use sqlx::PgPool;

/// 咨询工作台 / 系统告警列表行（/staffmessages）。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct StaffMessageRow {
    pub id: i64,
    pub username: Option<String>,
    pub subject: String,
    pub body: String,
    pub answered: i32,
    pub answered_by: Option<String>,
    pub answer: Option<String>,
    pub answered_at: Option<chrono::DateTime<chrono::Utc>>,
    pub permission: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

/// 工单列表行（/stafftickets）。`answer` 随行携带：工单视图此前整条
/// 链路不携带答复原文，staff 在工单 tab 只能改状态看不到答复了什么。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct TicketRow {
    pub id: i64,
    pub username: Option<String>,
    pub subject: String,
    pub priority: i16,
    pub assigned_to: Option<String>,
    pub ticket_status: i16,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub answered_at: Option<chrono::DateTime<chrono::Utc>>,
    pub answer: Option<String>,
}

/// 咨询工作台 / 系统告警列表 + 同过滤 total。
/// `alerts=false`：用户来信（permission IS NULL）；`true`：系统告警。
/// `answered=None` 不过滤。排序固定 `answered, id DESC`（分页对拍靠它）。
pub async fn list_staffmessages(
    db: &PgPool,
    alerts: bool,
    answered: Option<i32>,
    limit: i64,
    offset: i64,
) -> Result<(Vec<StaffMessageRow>, i64), sqlx::Error> {
    let filt = "FROM staffmessages s \
         LEFT JOIN users u ON u.id = s.user_id \
         LEFT JOIN users a ON a.id = s.answered_by \
         WHERE CASE WHEN $2 THEN s.permission IS NOT NULL \
                    ELSE s.permission IS NULL END \
           AND ($1::int IS NULL OR s.answered = $1)";
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) {filt}"))
        .bind(answered)
        .bind(alerts)
        .fetch_one(db)
        .await?;
    let rows = sqlx::query_as::<_, StaffMessageRow>(&format!(
        "SELECT s.id, u.username, s.subject, s.body, s.answered, \
                a.username AS answered_by, s.answer, s.answered_at, \
                s.permission, s.created_at \
         {filt} \
         ORDER BY CASE WHEN $2 THEN 0 ELSE s.answered END ASC, \
                  s.id DESC LIMIT $3 OFFSET $4"
    ))
    .bind(answered)
    .bind(alerts)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((rows, total))
}

/// 工单列表 + total（status=None 不过滤）。排序固定
/// `ticket_status, priority DESC, id DESC`（分页对拍靠它）。
pub async fn list_tickets(
    db: &PgPool,
    status: Option<i16>,
    limit: i64,
    offset: i64,
) -> Result<(Vec<TicketRow>, i64), sqlx::Error> {
    let filt = "FROM staffmessages s \
         LEFT JOIN users u ON u.id = s.user_id \
         LEFT JOIN users a ON a.id = s.assigned_to \
         WHERE ($1::smallint IS NULL OR s.ticket_status = $1) \
           AND s.permission IS NULL";
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) {filt}"))
        .bind(status)
        .fetch_one(db)
        .await?;
    let rows = sqlx::query_as::<_, TicketRow>(&format!(
        "SELECT s.id, u.username, s.subject, s.priority, \
                a.username AS assigned_to, s.ticket_status, s.created_at, \
                s.answered_at, s.answer \
         {filt} \
         ORDER BY s.ticket_status ASC, s.priority DESC, s.id DESC \
         LIMIT $2 OFFSET $3"
    ))
    .bind(status)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((rows, total))
}

/// 待处理系统告警数（/me/badges.staff.alerts；= alerts 列表缺省 total）。
pub async fn pending_alerts(db: &PgPool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM staffmessages \
         WHERE answered = 0 AND permission IS NOT NULL",
    )
    .fetch_one(db)
    .await
}
