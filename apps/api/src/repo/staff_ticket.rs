//! staffmessages 工单状态 SQL 的唯一居所（FRAME §2 H 层下沉，IA v2.2）。
//!
//! 消费方 community_http/staff_write.rs（规则与常量）← staff_answer /
//! ticket / staffbox 三个 handler。业务规则（状态机、answered 派生）在
//! H 层那件里声明，SQL 只在这里出现一次。
//!
//! 约定：
//!   - 工单写口只碰 **用户来信**（`permission IS NULL`）；系统告警行不进
//!     工单状态机，传告警 id 进来返回 0 行。
//!   - 系统告警状态只住独立列 `alert_state`（0582：0 待处理 / 1 已归档）；
//!     归档写口只改 alert_state，不碰 answered / ticket_status。
//!   - `answered` 的派生规则只在 SQL 里出现一次：`ticket_status >= 2`。
//!   - 写口门禁 scripts/staffmsg_write_guard.mjs 的白名单是本文件。
//!   - 列表读（/staffmessages /stafftickets + total）在同目录
//!     staff_ticket_list.rs。

use sqlx::PgConnection;

/// 咨询工作台 / 系统告警列表行（/staffmessages）。
/// 工单四态（与 0078 / 前端 TicketRow 注释同口径）。
pub const NEW: i16 = 0;
pub const PROGRESS: i16 = 1;
pub const ANSWERED: i16 = 2;
pub const CLOSED: i16 = 3;

/// 存在未答复追问（与 `staff_note::unanswered_n` / 列表 `note_pending` 同口径）。
pub(crate) const PENDING_NOTES_SQL: &str = "EXISTS (\
     SELECT 1 FROM staffmessage_notes n \
      WHERE n.staffmessage_id = staffmessages.id \
        AND (staffmessages.last_answer_at IS NULL \
             OR n.created_at > staffmessages.last_answer_at))";

/// 推进一条用户来信的工单状态（唯一写点）。
///
/// - `answered` 按目标状态派生：`>=2` ⇒ 1，否则 0。
/// - 只有真答复（`answer=Some`）才刷新 answered_by / answered_at / last_answer_at；
///   仅状态迁移（关闭、重开、置已答复）不能冒充一次答复。
/// - 有未答复追问时，无答复的 `to >= 2` 迁移不生效（返回 0，调用方回滚）。
/// - 接连接而非连接池：单条答复口与「给来信人发 PM」同一事务。
///
/// 返回受影响行数（0 = 不存在 / 是告警行 / 并发下状态已变）。
///
/// ⚠ WHERE 守卫必须与 community_http/staff_write.rs 的 `legal_transition`
/// **同义**（单向推进 + 关闭单仅可重开到处理中）。2026-12-22 本地 API
/// 断言抓到过两层分叉：规则层放行 3→1，SQL 只写 `<=` 把它拒了。
/// 改任一侧都要跑 _scratch/ia_v2_api_assert.py 的 A5。
pub async fn advance(
    conn: &mut PgConnection,
    id: i64,
    to: i16,
    by: i64,
    answer: Option<&str>,
) -> Result<u64, sqlx::Error> {
    let sql = format!(
        "UPDATE staffmessages SET \
            ticket_status = $2, \
            answered = CASE WHEN $2::smallint >= 2 THEN 1 ELSE 0 END, \
            answered_by = CASE WHEN $2::smallint >= 2 AND $4::text IS NOT NULL \
                THEN $3 ELSE answered_by END, \
            answered_at = CASE WHEN $2::smallint >= 2 AND $4::text IS NOT NULL \
                THEN COALESCE(answered_at, clock_timestamp()) \
                ELSE answered_at END, \
            last_answer_at = CASE WHEN $2::smallint >= 2 \
                AND $4::text IS NOT NULL THEN clock_timestamp() \
                ELSE last_answer_at END, \
            answer = COALESCE($4, answer) \
         WHERE id = $1 AND permission IS NULL \
           AND (ticket_status <= $2 OR (ticket_status = 3 AND $2 = 1)) \
           AND ($4::text IS NOT NULL OR $2::smallint < 2 \
                OR NOT {PENDING_NOTES_SQL})"
    );
    let n = sqlx::query(&sql)
        .bind(id)
        .bind(to)
        .bind(by)
        .bind(answer)
        .execute(conn)
        .await?
        .rows_affected();
    Ok(n)
}

/// 批量把一组用户来信推进到目标状态（批量「标记已答复」）。
/// 告警行 id 混进 ids 时静默跳过（WHERE 守卫）。
/// 带未答复追问的单**不标记**（2026-12-24 审查：旧版把它们置成 answered=1/
/// 待确认却不刷 last_answer_at，会员因 note_pending>0 不能追问、员工因
/// answered=1 不能答复，两边卡死）；这种单必须逐张点开写答复。
pub async fn advance_many(
    db: &sqlx::PgPool,
    ids: &[i64],
    to: i16,
    by: i64,
) -> Result<u64, sqlx::Error> {
    if ids.is_empty() {
        return Ok(0);
    }
    let sql = format!(
        "UPDATE staffmessages SET \
            ticket_status = $2, \
            answered = CASE WHEN $2::smallint >= 2 THEN 1 ELSE 0 END, \
            answered_by = CASE WHEN $2::smallint >= 2 \
                THEN $3 ELSE answered_by END, \
            answered_at = CASE WHEN $2::smallint >= 2 \
                THEN COALESCE(answered_at, clock_timestamp()) \
                ELSE answered_at END \
         WHERE id = ANY($1) AND permission IS NULL \
           AND ticket_status < $2 \
           AND NOT {PENDING_NOTES_SQL}"
    );
    let n = sqlx::query(&sql)
        .bind(ids)
        .bind(to)
        .bind(by)
        .execute(db)
        .await?
        .rows_affected();
    Ok(n)
}

/// 批量归档系统告警（IA v2.3 / 0582 alert_state）。
/// 只碰告警行（`permission IS NOT NULL`）且只把 `alert_state` 0 → 1；
/// 用户来信 id 混进 ids 时静默跳过——归档告警是「看过了」，不是「答复了」，
/// 绝不能把来信推成已答复，也不能改告警的 answered / ticket_status（旧列）。
/// 已归档的（alert_state=1）不动；返回实际归档条数。
pub async fn archive_alerts_many(
    db: &sqlx::PgPool,
    ids: &[i64],
) -> Result<u64, sqlx::Error> {
    if ids.is_empty() {
        return Ok(0);
    }
    let n = sqlx::query(
        "UPDATE staffmessages SET alert_state = 1 \
         WHERE id = ANY($1) AND permission IS NOT NULL AND alert_state = 0",
    )
    .bind(ids)
    .execute(db)
    .await?
    .rows_affected();
    Ok(n)
}

/// 用户确认关闭（2 已答复待确认 → 3）：仅来信人本人可关。
pub async fn confirm_close(
    db: &sqlx::PgPool,
    id: i64,
    uid: i64,
) -> Result<u64, sqlx::Error> {
    let n = sqlx::query(
        "UPDATE staffmessages SET \
            ticket_status = 3, \
            answered = 1 \
         WHERE id = $1 AND user_id = $2 AND permission IS NULL \
           AND ticket_status = 2",
    )
    .bind(id)
    .bind(uid)
    .execute(db)
    .await?
    .rows_affected();
    Ok(n)
}

/// 用户追问后的状态回退（0578）：**仅** 2 已答复待确认 → 1 处理中。
///
/// 这是状态机里唯一一条「用户侧回退」边——用户追问等于说「没解决」，
/// 「待确认」这个状态不再成立。与 staff 侧重开（3 → 1，走 `advance`）
/// 是两条独立的边：本函数的 WHERE 钉死 `ticket_status = 2`，拿它去推
/// 其它任何状态都返回 0 行。`answered` 随之派生回 0，于是这张单重新进
/// `/staffmessages?open=1` 的待答复队列，且现有 `staff_answer` 入口
/// （`answered = 0 AND ticket_status < 3`）无需改动即可答第二轮。
///
/// `answered_at` / `answered_by` / `answer` 不动：它们继续表示「上一轮
/// 答复」，时间线由 staffmessage_notes 重建。
pub async fn reopen_on_note(
    conn: &mut PgConnection,
    id: i64,
    uid: i64,
) -> Result<u64, sqlx::Error> {
    let n = sqlx::query(
        "UPDATE staffmessages SET \
            ticket_status = 1, \
            answered = 0 \
         WHERE id = $1 AND user_id = $2 AND permission IS NULL \
           AND ticket_status = 2",
    )
    .bind(id)
    .bind(uid)
    .execute(conn)
    .await?
    .rows_affected();
    Ok(n)
}

/// 锁定并读取一条**用户来信**的当前状态（状态推进前校验用）。
/// 告警行 / 不存在 → None。
pub async fn lock_status(
    conn: &mut PgConnection,
    id: i64,
) -> Result<Option<i16>, sqlx::Error> {
    sqlx::query_scalar::<_, i16>(
        "SELECT ticket_status FROM staffmessages \
         WHERE id = $1 AND permission IS NULL FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(conn)
    .await
}

/// 答复前锁行并取 (来信人, 主题)。不存在 / 告警 / 已答复 / 已关闭 → None。
/// 2026-12-24 审查：旧版在事务外普通 SELECT answered=0，两个值班员同时答
/// 同一单会都通过预检、各发一封 PM；改成事务内 `FOR UPDATE` 串行，后到者
/// 等锁释放后按新状态重判 → None。
pub async fn lock_answer_target(
    conn: &mut PgConnection,
    id: i64,
) -> Result<Option<(i64, String)>, sqlx::Error> {
    sqlx::query_as::<_, (i64, String)>(
        "SELECT user_id, subject FROM staffmessages \
         WHERE id = $1 AND permission IS NULL AND answered = 0 \
           AND ticket_status < 3 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(conn)
    .await
}

/// 只改优先级 / 指派（不碰状态两列）。`assign=None` 完全不碰指派列
/// （旧写法先读当前值再 COALESCE 回写，会把并发清派/改派覆盖回旧值）；
/// `Some(None)` = 显式清空；`Some(Some(uid))` = 指派给 uid。
pub async fn set_fields(
    conn: &mut PgConnection,
    id: i64,
    priority: Option<i16>,
    assign: Option<Option<i64>>,
) -> Result<u64, sqlx::Error> {
    let (touch, assignee) = match assign {
        Some(v) => (true, v),
        None => (false, None),
    };
    sqlx::query(
        "UPDATE staffmessages SET \
            priority = COALESCE($2, priority), \
            assigned_to = CASE WHEN $3 THEN $4::bigint ELSE assigned_to END \
         WHERE id = $1 AND permission IS NULL",
    )
    .bind(id)
    .bind(priority)
    .bind(touch)
    .bind(assignee)
    .execute(conn)
    .await
    .map(|r| r.rows_affected())
}

/// 指派目标的 uid（必须是 class≥50 的在册账号）。
pub async fn assignee_uid(
    conn: &mut PgConnection,
    username: &str,
) -> Result<Option<i64>, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT id FROM users WHERE username = $1 AND class_id >= 50",
    )
    .bind(username)
    .fetch_optional(conn)
    .await
}

#[cfg(test)]
mod tests;
