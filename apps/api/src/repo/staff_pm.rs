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
//!
//! 2026-12-23 IA v2.5：会员私信也要会话视图。`pm_threads` / `pm_with`
//! 是通用实现（`staff_only` 只多一道「对方须是管理组」），老的 `staff_pm_*`
//! 委托过去。**可见性**：只聚合我这一端还看得见的信（收到的 `location=1`、
//! 我发的 `saved=1`）——不加这两道，删掉的信在会话里原样冒出来（staff
//! 视图之前就漏了）。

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
    /// 我发出去、我这一端还看得见的条数（「已发送」视图按它过滤：
    /// 0 = 纯收件的会话，不该出现在已发送里）
    pub n_mine: i64,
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
///
/// 2026-12-23 起委托给 [`pm_threads`]（只多一道「对方须是管理组」）：
/// 会员私信也要会话视图，两套 SQL 只差一个过滤，别抄两份。
/// `viewer_staff` 必须由调用方按真实身份传（`auth.class_id >= 90`）：
/// 会员的「管理组回信」视图看的是管理组→我 的单向答复，不能套员工侧的
/// 「待回复」判据（2026-12-24 审查抓到会员视图 3/3 全亮待回复）。
pub async fn staff_pm_threads(
    db: &PgPool,
    me: i64,
    limit: i64,
    offset: i64,
    viewer_staff: bool,
) -> DomainResult<Vec<PmThread>> {
    pm_threads(db, me, limit, true, viewer_staff, false, offset).await
}

/// 我与某位管理组成员的往来消息（展开一个会话），最新在前。
pub async fn staff_pm_with(
    db: &PgPool,
    me: i64,
    other: i64,
    limit: i64,
    offset: i64,
) -> DomainResult<Vec<PmThreadMsg>> {
    pm_with(db, me, other, limit, offset, true).await
}

/// 会话列表（会员私信 `/messages/threads` 与管理组信箱共用）。
///
/// `staff_only=true` ⇒ 对方须是管理组成员，待回复在前。
/// `sent_only=true` ⇒ 至少有一条我发的消息，须在列表截断前筛选。
///
/// `viewer_staff`：会员看「管理组 → 我」的私信不算待回复（2026-12-23 走查
/// 截图抓到：会员私信列表五行全是「待处理」）。管理组发给会员的是工单
/// 答复 / 举报结果这类**单向通知**——本地 1875 条私信里 1806 条是这种；
/// 会员要跟进走工单追问，不是回这封信（方案 §51 同一原则，员工侧的
/// 「管理组回信」一直这么判）。员工之间互发仍是会话，不受影响。
///
/// 结构（2026-12-23 性能修正）：先从「我」出发取我参与的消息——两个方向
/// 各自走自己的部分索引（`idx_messages_sender_saved` / `idx_messages_receiver_live`），
/// 再**按会话聚合一次**。此前是「对外层每条消息做一次 LATERAL」，LATERAL 里
/// 又是 OR 两段没法走索引 ⇒ root 本地实测 LATERAL 跑 1820 次、每次全表扫
/// messages（32 万 buffer 命中），0.77s；现网消息更多、这又是全站用户的私信
/// 主列表，不修就是数秒。
pub async fn pm_threads(
    db: &PgPool,
    me: i64,
    limit: i64,
    staff_only: bool,
    viewer_staff: bool,
    sent_only: bool,
    offset: i64,
) -> DomainResult<Vec<PmThread>> {
    let staff_gate = if staff_only {
        "AND o.class_id >= 90"
    } else {
        ""
    };
    let reply_order = if staff_only { "needs_reply DESC," } else { "" };
    // 会话只收**私信**（kind IS NULL，本站私信的 kind 为空）：mass_pm / system /
    // report_resolved 是员工触发的单向通知，不是对话——放进会话会把发群发的
    // 员工的列表淹成自己的广播副本，也会给每个会员凭空多出一个「root 会话」。
    let sql = format!(
        "WITH mine AS ( \
           SELECT id, sender_id, receiver_id, subject, body, created_at, \
                  unread, 1 AS from_me \
             FROM messages WHERE sender_id = $1 AND saved = 1 \
                  AND kind IS NULL AND receiver_id <> sender_id \
           UNION ALL \
           SELECT id, sender_id, receiver_id, subject, body, created_at, \
                  unread, 0 AS from_me \
             FROM messages WHERE receiver_id = $1 AND location = 1 \
                  AND kind IS NULL AND receiver_id <> sender_id \
                  AND folder IS NULL \
         ), per AS ( \
           SELECT CASE WHEN from_me = 1 THEN receiver_id ELSE sender_id END \
                      AS other_id, * \
             FROM mine \
         ), agg AS ( \
           SELECT other_id, count(*) AS n, \
                  count(*) FILTER (WHERE from_me = 0 AND unread) AS unread, \
                  count(*) FILTER (WHERE from_me = 1) AS n_mine, \
                  max(created_at) FILTER (WHERE from_me = 0) \
                      AS last_from_them_at, \
                  max(created_at) FILTER (WHERE from_me = 1) \
                      AS last_from_me_at, \
                  (array_agg(id ORDER BY id DESC))[1] AS last_id \
             FROM per WHERE other_id IS NOT NULL AND other_id <> $1 \
             GROUP BY other_id \
         ) \
         SELECT o.id AS other_id, o.username AS other_name, \
                a.n, a.unread, a.n_mine, \
                m.id AS last_id, m.subject AS last_subject, \
                m.body AS last_body, m.created_at AS last_at, \
                (m.sender_id = $1) AS last_from_me, \
                COALESCE(a.last_from_them_at > a.last_from_me_at, \
                         a.last_from_them_at IS NOT NULL) \
                    AND ($3 OR o.class_id < 90) AS needs_reply, \
                COALESCE(a.last_from_them_at IS NULL, true) AS i_started \
           FROM agg a \
           JOIN per m ON m.id = a.last_id \
           JOIN users o ON o.id = a.other_id \
          WHERE (NOT $4 OR a.n_mine > 0) {staff_gate} \
          ORDER BY {reply_order} last_at DESC, last_id DESC \
          LIMIT $2 OFFSET $5"
    );
    let rows = sqlx::query_as::<_, PmThread>(sql.as_str())
        .bind(me)
        .bind(limit)
        .bind(viewer_staff)
        .bind(sent_only)
        .bind(offset.max(0))
        .fetch_all(db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(rows)
}

/// 我与某人的往来消息（展开一个会话），最新在前；`offset` 供翻页看更早。
///
/// `staff_only=true` ⇒ 对方须是管理组成员（`/messages/staff?with=`），
/// 不是则回空表；否则任意用户（`/messages/with`）。两者都只查「我参与的」，
/// 看不到他人会话。
pub async fn pm_with(
    db: &PgPool,
    me: i64,
    other: i64,
    limit: i64,
    offset: i64,
    staff_only: bool,
) -> DomainResult<Vec<PmThreadMsg>> {
    // staff 门禁只判「对方这一端」：会话里的每条消息两端都是 me/other，
    // 查一次 users 够了，不必 EXISTS 进主查询。
    if staff_only {
        let ok: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM users \
                          WHERE id = $1 AND class_id >= 90)",
        )
        .bind(other)
        .fetch_one(db)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        if !ok {
            return Ok(Vec::new());
        }
    }
    // 两个方向 UNION ALL（不是 OR）：各自走自己的部分索引（sender_saved /
    // receiver_live），OR 两段优化器只能全表扫（与 pm_threads 同一修正）
    let rows = sqlx::query_as::<_, PmThreadMsg>(
        "SELECT * FROM ( \
           SELECT m.id, m.sender_id, su.username AS sender_name, \
                  m.receiver_id, ru.username AS receiver_name, \
                  m.subject, m.body, m.created_at, m.read_at, m.unread, \
                  true AS from_me \
             FROM messages m \
             LEFT JOIN users su ON su.id = m.sender_id \
             LEFT JOIN users ru ON ru.id = m.receiver_id \
            WHERE m.sender_id = $1 AND m.receiver_id = $2 AND m.saved = 1 \
              AND m.kind IS NULL \
           UNION ALL \
           SELECT m.id, m.sender_id, su.username AS sender_name, \
                  m.receiver_id, ru.username AS receiver_name, \
                  m.subject, m.body, m.created_at, m.read_at, m.unread, \
                  false AS from_me \
             FROM messages m \
             LEFT JOIN users su ON su.id = m.sender_id \
             LEFT JOIN users ru ON ru.id = m.receiver_id \
            WHERE m.receiver_id = $1 AND m.sender_id = $2 \
              AND m.location = 1 AND m.kind IS NULL AND m.folder IS NULL \
         ) u ORDER BY id DESC LIMIT $3 OFFSET $4",
    )
    .bind(me)
    .bind(other)
    .bind(limit)
    .bind(offset.max(0))
    .fetch_all(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(rows)
}
