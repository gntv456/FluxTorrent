//! AI 代管动作的事务写口与运行记录（0590；H 层禁 SQL 故集中在此）。
//!
//! 写库纪律：
//!   * staffmessages 只经 `staff_ticket::advance` 唯一写口推进（本文件绝不
//!     出现 UPDATE staffmessages，守 staffmsg_write_guard）；
//!   * 审种走服务层 `services::review_decide::decide_one`（在调用方），
//!     本文件只处理裁决单、案件协同与工单回信/关闭；
//!   * 所有动作带状态守卫（pending / FOR UPDATE 锁行），并发下幂等或拒绝。

use serde::Serialize;
use sqlx::PgPool;

use crate::repo::staff_ticket;

/// 裁决一条 pending 举报（SQL 与 torrent_http/trump_admin.rs 同口径）。
/// 返回 Some("accepted"/"rejected")；None = 不存在或已裁决（未改动）。
pub async fn resolve_trump(
    db: &PgPool,
    actor: i64,
    trump_id: i64,
    accept: bool,
    note: &str,
) -> sqlx::Result<Option<&'static str>> {
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT torrent_id, status FROM torrent_trumps WHERE id = $1 \
         FOR UPDATE",
    )
    .bind(trump_id)
    .fetch_optional(db)
    .await?;
    let Some((torrent_id, status)) = row else {
        return Ok(None);
    };
    if status != "pending" {
        return Ok(None);
    }
    let new_status = if accept { "accepted" } else { "rejected" };
    let mut tx = db.begin().await?;
    sqlx::query(
        "UPDATE torrent_trumps SET status = $1, handled_by = $2, \
         handled_at = now() WHERE id = $3",
    )
    .bind(new_status)
    .bind(actor)
    .bind(trump_id)
    .execute(&mut *tx)
    .await?;
    if accept {
        let deny = if note.trim().is_empty() {
            "AI 裁决：本种被判定为劣质/重复，已由更优版本替代".to_string()
        } else {
            format!("AI 裁决：{}", note.trim())
        };
        sqlx::query(
            "UPDATE torrents SET approval_status = 2, deny_note = $1 \
             WHERE id = $2",
        )
        .bind(&deny)
        .bind(torrent_id)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE torrent_trumps SET status = 'superseded', \
             handled_by = $1, handled_at = now() \
             WHERE torrent_id = $2 AND status = 'pending' AND id <> $3",
        )
        .bind(actor)
        .bind(torrent_id)
        .bind(trump_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Some(new_status))
}

/// 认领或释放 cheat 案件（与 cheat_case_claim 同守卫），返回影响行数。
pub async fn set_case_claim(
    db: &PgPool,
    actor: i64,
    id: i64,
    release: bool,
) -> sqlx::Result<u64> {
    let sql = if release {
        "UPDATE reports SET status = 0, claimed_by = NULL, claimed_at = NULL \
         WHERE id = $1 AND ref_type = 'cheat' AND status = 2 \
         AND claimed_by = $2"
    } else {
        "UPDATE reports SET status = 2, claimed_by = $2, claimed_at = now() \
         WHERE id = $1 AND ref_type = 'cheat' AND status IN (0, 2) \
         AND (claimed_by IS NULL OR claimed_by = $2)"
    };
    Ok(sqlx::query(sql)
        .bind(id)
        .bind(actor)
        .execute(db)
        .await?
        .rows_affected())
}

/// 写 cheat 案件协同备注（同 cheat_case_note），返回新备注 id（不存在则 None）。
pub async fn add_case_note(
    db: &PgPool,
    actor: i64,
    id: i64,
    body: &str,
) -> sqlx::Result<Option<i64>> {
    sqlx::query_scalar(
        "INSERT INTO case_notes (case_id, author_id, body) \
         SELECT $1, $2, $3 WHERE EXISTS(\
           SELECT 1 FROM reports WHERE id = $1 AND ref_type = 'cheat') \
         RETURNING id",
    )
    .bind(id)
    .bind(actor)
    .bind(body)
    .fetch_optional(db)
    .await
}

/// AI 代管回信：锁行 → 发站内私信 → 经唯一写口 advance 置「已答复」(2)。
/// 返回 false = 来信不存在 / 已答复（整事务回滚，不会只发私信不改状态）。
pub async fn reply_ticket(
    db: &PgPool,
    actor: i64,
    id: i64,
    answer: &str,
) -> sqlx::Result<bool> {
    let mut tx = db.begin().await?;
    let orig = staff_ticket::lock_answer_target(&mut tx, id).await?;
    let Some((uid, subject)) = orig else {
        return Ok(false);
    };
    sqlx::query(
        "INSERT INTO messages (sender_id, receiver_id, subject, body, \
         location, saved, unread) VALUES ($1, $2, $3, $4, 1, 1, true)",
    )
    .bind(actor)
    .bind(uid)
    .bind(format!("Re: {}", subject))
    .bind(answer.trim())
    .execute(&mut *tx)
    .await?;
    let n = staff_ticket::advance(
        &mut tx,
        id,
        staff_ticket::ANSWERED,
        actor,
        Some(answer.trim()),
    )
    .await?;
    if n == 0 {
        return Ok(false);
    }
    tx.commit().await?;
    Ok(true)
}

/// 关闭工单（仅允许关已答复(2)且无未答追问的单，防 AI 直接关掉未读求助）。
pub async fn close_answered_ticket(
    db: &PgPool,
    actor: i64,
    id: i64,
) -> sqlx::Result<&'static str> {
    let mut tx = db.begin().await?;
    let cur = staff_ticket::lock_status(&mut tx, id).await?;
    match cur {
        None => return Ok("工单不存在或不是用户来信"),
        Some(s) if s != staff_ticket::ANSWERED => {
            return Ok("仅允许关闭「已答复」状态的工单");
        }
        _ => {}
    }
    let n =
        staff_ticket::advance(&mut tx, id, staff_ticket::CLOSED, actor, None)
            .await?;
    if n == 0 {
        return Ok("存在未答复追问或状态已变化，拒绝关闭");
    }
    tx.commit().await?;
    Ok("已关闭")
}

/// 一条 AI 运行记录（写库 + 面板历史回看）。
pub async fn record_run(
    db: &PgPool,
    actor: i64,
    task: &str,
    mode: &str,
    summary: &str,
    results: &serde_json::Value,
    route: &str,
    ms: u64,
) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "INSERT INTO ai_action_runs \
         (actor_id, task, mode, summary, results, model_route, ms) \
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
    )
    .bind(actor)
    .bind(task)
    .bind(mode)
    .bind(summary.chars().take(500).collect::<String>())
    .bind(results)
    .bind(route)
    .bind(ms.min(3_600_000) as i64)
    .fetch_one(db)
    .await
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ActionRunRow {
    pub id: i64,
    pub actor_id: i64,
    pub task: String,
    pub mode: String,
    pub summary: String,
    pub results: serde_json::Value,
    pub model_route: String,
    pub ms: i64,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn list_runs(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<ActionRunRow>> {
    sqlx::query_as(
        "SELECT id, actor_id, task, mode, summary, results, model_route, ms, \
         created_at FROM ai_action_runs ORDER BY id DESC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}
