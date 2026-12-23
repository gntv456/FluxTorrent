//! 管理组私信（staff↔staff）的 SQL 唯一居所（FRAME §2：H 层禁 sqlx）。
//!
//! 2026-12-23 站长反馈「查看了信件也没什么变化，有没有回复也不知道」。
//! 此前 `/messages/staff` 是**单条消息平铺**：root 自己群发的广播（主站
//! 「发布权限下调」38 人、「工资已发放」19 人）和真人来信混排，真正在等
//! 回复的会话被淹没；每行只有「对方 + 主题 + 时间」，已读没读、回没回
//! 都看不出来（SQL 连 `unread` 列都没查）。
//!
//! 这里按**会话**（我 ↔ 某位管理组成员）聚合：
//! - `needs_reply` = 对方发来的最后一条晚于我发出去的最后一条。这是
//!   「对方在等我回」的唯一可靠判据——别按主题 `Re:` 前缀串线程：前端
//!   回复此前不传 `reply_to`，后端收到也只用来拼主题不落库，历史数据里
//!   「回复」与「新私信」无法区分。
//! - `i_started` = 会话里全是我发的（群发通知/公告）——归到「我发出的」，
//!   不与待处理来信混排。
//! - ⚠ 两个边界都要 COALESCE：对方从未发过 ⇒ `last_from_them_at` NULL；
//!   我从未发过 ⇒ `last_from_me_at` NULL。裸比较 `NULL > x` 得 NULL，
//!   **「对方来信、我一条没回」这个最该标待回复的场景反而会漏**（本地
//!   用夹具实测抓到的）。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 一行 = 我与某位管理组成员的一个会话。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct PmThread {
    pub other_id: i64,
    pub other_name: Option<String>,
    /// 消息总数（双向）
    pub n: i64,
    /// 对方发来、我还没读的条数
    pub unread: i64,
    /// 最近一条消息（摘要用）
    pub last_id: i64,
    pub last_subject: String,
    pub last_body: String,
    pub last_at: chrono::DateTime<chrono::Utc>,
    /// 最近一条是我发的
    pub last_from_me: bool,
    /// 对方发来的最后一条晚于我发出去的最后一条（对方在等我回）
    pub needs_reply: bool,
    /// 会话里全是我发的（我群发的通知/公告，对方从未回过）
    pub i_started: bool,
}

/// 会话里的一条消息（展开用）。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct PmThreadMsg {
    pub id: i64,
    pub sender_id: i64,
    pub sender_name: Option<String>,
    pub receiver_id: i64,
    pub receiver_name: Option<String>,
    pub subject: String,
    pub body: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub read_at: Option<chrono::DateTime<chrono::Utc>>,
    pub unread: Option<bool>,
    /// 这条是我发的
    pub from_me: bool,
}

/// 我与全部管理组成员的会话列表，待回复在前、其余按最近活动倒序。
pub async fn staff_pm_threads(
    db: &PgPool,
    me: i64,
    limit: i64,
) -> DomainResult<Vec<PmThread>> {
    // 每条消息的「对方」= 不是我的那一端。last_* 用 DISTINCT ON 保证来自
    // **同一条**消息（分别 MAX 会把两个人说的串到一行）。
    let rows = sqlx::query_as::<_, PmThread>(
        "SELECT * FROM ( \
           SELECT DISTINCT ON (o.id) \
                  o.id AS other_id, o.username AS other_name, \
                  a.n, a.unread, \
                  m.id AS last_id, m.subject AS last_subject, \
                  m.body AS last_body, m.created_at AS last_at, \
                  (m.sender_id = $1) AS last_from_me, \
                  COALESCE(a.last_from_them_at > a.last_from_me_at, \
                           a.last_from_them_at IS NOT NULL) AS needs_reply, \
                  COALESCE(a.last_from_them_at IS NULL, true) AS i_started \
           FROM messages m \
           JOIN users o ON o.id = CASE WHEN m.sender_id = $1 \
                                       THEN m.receiver_id ELSE m.sender_id END \
           JOIN LATERAL ( \
             SELECT count(*) AS n, \
                    count(*) FILTER (WHERE x.receiver_id = $1 \
                                      AND x.unread) AS unread, \
                    max(x.created_at) FILTER (WHERE x.sender_id <> $1) \
                        AS last_from_them_at, \
                    max(x.created_at) FILTER (WHERE x.sender_id = $1) \
                        AS last_from_me_at \
             FROM messages x \
             WHERE (x.sender_id = $1 AND x.receiver_id = o.id) \
                OR (x.receiver_id = $1 AND x.sender_id = o.id) \
           ) a ON true \
           WHERE ((m.sender_id = $1 AND m.receiver_id = o.id) \
               OR (m.receiver_id = $1 AND m.sender_id = o.id)) \
             AND EXISTS (SELECT 1 FROM users su \
                         WHERE su.id = o.id AND su.class_id >= 90) \
           ORDER BY o.id, m.id DESC \
         ) t \
         ORDER BY needs_reply DESC, last_at DESC \
         LIMIT $2",
    )
    .bind(me)
    .bind(limit)
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(rows)
}

/// 我与某一位管理组成员的往来消息（展开一个会话），最新在前。
pub async fn staff_pm_with(
    db: &PgPool,
    me: i64,
    other: i64,
    limit: i64,
) -> DomainResult<Vec<PmThreadMsg>> {
    let rows = sqlx::query_as::<_, PmThreadMsg>(
        "SELECT m.id, m.sender_id, su.username AS sender_name, \
                m.receiver_id, ru.username AS receiver_name, \
                m.subject, m.body, m.created_at, m.read_at, m.unread, \
                (m.sender_id = $1) AS from_me \
         FROM messages m \
         LEFT JOIN users su ON su.id = m.sender_id \
         LEFT JOIN users ru ON ru.id = m.receiver_id \
         WHERE ((m.sender_id = $1 AND m.receiver_id = $2) \
             OR (m.receiver_id = $1 AND m.sender_id = $2)) \
           AND EXISTS (SELECT 1 FROM users su \
                       WHERE su.id = $2 AND su.class_id >= 90) \
         ORDER BY m.id DESC LIMIT $3",
    )
    .bind(me)
    .bind(other)
    .bind(limit)
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(rows)
}
