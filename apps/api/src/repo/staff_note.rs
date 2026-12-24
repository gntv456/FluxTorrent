//! staffmessage_notes（工单追问）的 SQL 唯一居所（信箱重设计 0578）。
//!
//! 与 repo/staff_ticket.rs 同一纪律：handler 里不出现 SQL。区别是本件
//! **不碰** staffmessages 的 `answered` / `ticket_status` 两列——追问后的
//! 状态回退（2 → 1）仍走 staff_ticket::advance 这唯一写口，这里只负责
//! 子表的读写，以及给列表读侧补「追问数 / 最后追问时间」两列。

use sqlx::PgConnection;
use sqlx::PgPool;

/// 一条追问。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct NoteRow {
    pub id: i64,
    pub staffmessage_id: i64,
    pub sender_user_id: Option<i64>,
    pub body: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

/// 写入一条追问。`uid` = 来信人本人（handler 已校验）。
pub async fn insert(
    conn: &mut PgConnection,
    staffmessage_id: i64,
    uid: i64,
    body: &str,
) -> Result<i64, sqlx::Error> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO staffmessage_notes \
            (staffmessage_id, sender_user_id, body, created_at) \
         VALUES ($1, $2, $3, clock_timestamp()) RETURNING id",
    )
    .bind(staffmessage_id)
    .bind(uid)
    .bind(body)
    .fetch_one(conn)
    .await?;
    Ok(id)
}

/// 我的工单列表行（/me/staffmessages）。从 community_http/staffbox.rs
/// 的 MyTicketRow 迁来——行结构随 SQL 住这里（FRAME §2：H 层不定义
/// sqlx 行）。0578 起随带两列追问计数。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct MyTicketRow {
    pub id: i64,
    pub subject: String,
    pub body: String,
    pub ticket_status: i16,
    pub priority: i16,
    pub answer: Option<String>,
    pub answered_at: Option<chrono::DateTime<chrono::Utc>>,
    /// 最近一次答复时间（每次答复刷新）。前端时间线用它把追问分到最新
    /// 答复的两侧——`answered_at` 是首次答复时间，第二轮答复不动它。
    pub last_answer_at: Option<chrono::DateTime<chrono::Utc>>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    /// 未答复的追问数（>0 = 用户在等管理组回；此时不能再追加）
    pub note_pending: i64,
    /// 追问总条数（行内「追问 N」徽标）
    pub note_n: i64,
}

/// 来信人自己的工单列表（最近 50 张，新→旧），随带两列追问计数。
/// 未答复判定与 `unanswered_n` 同一口径：追问时间晚于最近答复才算。
pub async fn my_tickets(
    db: &PgPool,
    uid: i64,
) -> Result<Vec<MyTicketRow>, sqlx::Error> {
    sqlx::query_as::<_, MyTicketRow>(
        "SELECT s.id, s.subject, s.body, s.ticket_status, \
                s.priority, s.answer, s.answered_at, s.last_answer_at, \
                s.created_at, \
                (SELECT count(*) FROM staffmessage_notes n \
                    WHERE n.staffmessage_id = s.id \
                      AND (s.last_answer_at IS NULL OR \
                           n.created_at > s.last_answer_at)) AS note_pending, \
                (SELECT count(*) FROM staffmessage_notes n \
                    WHERE n.staffmessage_id = s.id) AS note_n \
         FROM staffmessages s \
         WHERE s.user_id = $1 AND s.permission IS NULL \
         ORDER BY s.id DESC LIMIT 50",
    )
    .bind(uid)
    .fetch_all(db)
    .await
}

/// 锁定一张**用户来信**工单行并取 (来信人, 状态)。
/// 不存在 / 是系统告警行 → None。handler 的鉴权与状态校验都靠它，
/// `FOR UPDATE` 保证同一张单的并发追问串行（限流判定不会被竞态绕过）。
pub async fn lock_ticket(
    conn: &mut PgConnection,
    staffmessage_id: i64,
) -> Result<Option<(i64, i16)>, sqlx::Error> {
    sqlx::query_as::<_, (i64, i16)>(
        "SELECT user_id, ticket_status FROM staffmessages \
         WHERE id = $1 AND permission IS NULL FOR UPDATE",
    )
    .bind(staffmessage_id)
    .fetch_optional(conn)
    .await
}

/// 这张工单是否属于 `uid`（读侧鉴权；不锁行）。
pub async fn owned_by(
    db: &PgPool,
    staffmessage_id: i64,
    uid: i64,
) -> Result<bool, sqlx::Error> {
    let hit: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM staffmessages \
         WHERE id = $1 AND user_id = $2 AND permission IS NULL",
    )
    .bind(staffmessage_id)
    .bind(uid)
    .fetch_optional(db)
    .await?;
    Ok(hit.is_some())
}

/// 这张单是否是**用户来信**（员工读追问的鉴权：告警行没有追问，
/// 也不是「某位用户的工单」，不给读）。
pub async fn is_user_mail(
    db: &PgPool,
    staffmessage_id: i64,
) -> Result<bool, sqlx::Error> {
    let hit: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM staffmessages WHERE id = $1 AND permission IS NULL",
    )
    .bind(staffmessage_id)
    .fetch_optional(db)
    .await?;
    Ok(hit.is_some())
}

/// 一张工单的全部追问，按时间升序（时间线用）。
pub async fn list_for_ticket(
    db: &PgPool,
    staffmessage_id: i64,
) -> Result<Vec<NoteRow>, sqlx::Error> {
    sqlx::query_as::<_, NoteRow>(
        "SELECT id, staffmessage_id, sender_user_id, body, created_at \
         FROM staffmessage_notes WHERE staffmessage_id = $1 ORDER BY id",
    )
    .bind(staffmessage_id)
    .fetch_all(db)
    .await
}

/// 未答复的追问数：最后一条追问晚于**最近一次**答复 ⇒ 用户还在等。
/// 答复后即归零——「未答复前只能追加 1 条」靠它判。
///
/// ⚠ 必须比 `last_answer_at`（每次答复刷新），**不能**比 `answered_at`：
/// 后者是 COALESCE 保留的**首次**答复时间，追问后的第二轮答复不会动它，
/// 第二轮答完 note_pending 仍为 1，用户就被永久锁在「等待答复」里
/// （2026-12-23 本地端到端断言抓到）。
pub async fn unanswered_n(
    conn: &mut PgConnection,
    staffmessage_id: i64,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM staffmessage_notes n \
         JOIN staffmessages s ON s.id = n.staffmessage_id \
         WHERE n.staffmessage_id = $1 \
           AND (s.last_answer_at IS NULL \
                OR n.created_at > s.last_answer_at)",
    )
    .bind(staffmessage_id)
    .fetch_one(conn)
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 未答复判定与「答复后归零」是同一枚 SQL 的两面。这里钉住两件事：
    /// ① 比较方向——追问时间 **晚于** 最近答复才算未答复；② 比的是
    /// `last_answer_at` 而不是 `answered_at`（首次答复时间，第二轮不刷新）。
    /// 2026-12-23 本地端到端断言抓到过写成 answered_at 把用户永久锁死。
    ///
    /// 只扫 `#[cfg(test)]` 之前的源码：否则本断言里的字面量会把自己抓进去
    /// （源码扫描式测试的经典坑，首跑就撞上了）。
    #[test]
    fn unanswered_compares_note_after_latest_answer() {
        let src = include_str!("staff_note.rs");
        let code = src.split("#[cfg(test)]").next().unwrap_or("");
        assert!(
            code.contains("n.created_at > s.last_answer_at"),
            "未答复判定必须是 追问时间 > 最近答复时间(last_answer_at)"
        );
        assert!(
            !code.contains("created_at > s.answered_at"),
            "不能比 answered_at：那是首次答复时间，追问后的第二轮不刷新"
        );
    }
}
