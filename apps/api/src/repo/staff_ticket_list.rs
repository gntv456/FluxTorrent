//! staffmessages 列表读（咨询工作台 / 系统告警 / 工单 + 同过滤 total）。
//! 从 repo/staff_ticket.rs 拆出守 300 行门禁（IA v2.2）：那件是写口，
//! 这件是读口——`X-Total-Count` 与 rows 同 WHERE，保证 total ≥ rows.len()。
//! 行结构随 SQL 住这里（FRAME §2：H 层不定义 sqlx 行）。

use sqlx::PgPool;

/// 咨询工作台 / 系统告警列表行（/staffmessages）。
/// IA v2.3（合并页签）：用户来信面随行带工单三列（状态/优先级/指派）
/// ——同一批行此前要在「咨询工作台」「工单」两个页签之间切换才能
/// 既答复又改状态；告警面这三列恒为缺省（告警行不进工单状态机）。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct StaffMessageRow {
    pub id: i64,
    /// 来信人数字 id：阅读窗格 `/users/<id>` 用（用户名链接 404）。
    pub user_id: i64,
    pub username: Option<String>,
    pub subject: String,
    pub body: String,
    pub answered: i32,
    /// 系统告警独立状态（0582）：0 待处理 / 1 已归档；用户来信恒 0、不读。
    pub alert_state: i16,
    pub answered_by: Option<String>,
    pub answer: Option<String>,
    pub answered_at: Option<chrono::DateTime<chrono::Utc>>,
    /// 最近一次答复时间（每次答复刷新）。员工侧时间线用它把追问分到最新
    /// 答复两侧——`answered_at` 是首次答复时间，第二轮答复不动它。
    pub last_answer_at: Option<chrono::DateTime<chrono::Utc>>,
    pub permission: Option<String>,
    pub ticket_status: i16,
    pub priority: i16,
    pub assigned_to: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    /// 追问总条数（行内「追问 N」）；告警面恒 0
    pub note_n: i64,
    /// 未答复的追问数（>0 = 用户在等；与 staff_note::unanswered_n 同口径）
    pub note_pending: i64,
    /// 最后一条追问的正文（被追问的单：列表摘要换成它，值班员不用点开）
    pub note_last_body: Option<String>,
    /// 最后一条追问的时间（等待时长从它起算，不是首次来信）
    pub last_note_at: Option<chrono::DateTime<chrono::Utc>>,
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
/// `alerts=false`：用户来信（permission IS NULL），`state_filter` 匹配
/// `answered`；`true`：系统告警，匹配 `alert_state`（0582）。None 不过滤。
/// 排序固定 `answered, id DESC`（分页对拍靠它）。
pub async fn list_staffmessages(
    db: &PgPool,
    alerts: bool,
    state_filter: Option<i32>,
    limit: i64,
    offset: i64,
) -> Result<(Vec<StaffMessageRow>, i64), sqlx::Error> {
    let (rows, total, _) = list_staffmessages_faceted(
        db,
        alerts,
        state_filter,
        None,
        None,
        false,
        limit,
        offset,
    )
    .await?;
    Ok((rows, total))
}

/// 告警面各类计数（chips 上的数字）。键只含**实际有行**的类；`other`
/// 桶有行时一定出现——验收断言 Σfacets == total 靠它闭合。
#[derive(sqlx::FromRow, serde::Serialize)]
pub struct CatCount {
    pub cat: String,
    pub n: i64,
}

/// 同上，另返回各类 facets。facets 的 WHERE 与 total **完全相同、只少
/// cat 过滤**，于是 `Σ facets == total(不带 cat)` 是结构性保证而非巧合。
/// facets 只在告警面算（咨询面没有类别）。
/// `state_filter`：告警面匹配 `alert_state`（0582），用户来信面匹配 `answered`；
/// `status`：IA v2.3 合并页签——用户来信面按工单状态过滤（与
/// /stafftickets 的 status 同义）；告警面忽略它（告警行不进状态机）。
/// `open`：只看「待答复」（ticket_status IN (0,1)）；调用方保证与 status
/// 互斥（open 优先，status 传 None）。
pub async fn list_staffmessages_faceted(
    db: &PgPool,
    alerts: bool,
    state_filter: Option<i32>,
    cat: Option<&str>,
    status: Option<i16>,
    open: bool,
    limit: i64,
    offset: i64,
) -> Result<(Vec<StaffMessageRow>, i64, Vec<CatCount>), sqlx::Error> {
    // 合法类白名单：防把任意串拼进 LIKE/IN（这里用 = 绑参，白名单是为了
    // 语义稳定——拼错的 cat 回 0 行而不是 400，与 answered 的口径一致）
    const CATS: &[&str] =
        &["cheat", "traffic", "infra", "torrent", "security", "other"];
    let cat = cat.filter(|c| CATS.contains(&c));
    // 0578 追问：用户来信面按「最后活动时间」排——被追问的老单回到队列
    // 顶部，而不是按首次来信时间沉底。LATERAL 一次取齐每张单的追问数 /
    // 最后追问时间 / 未答复数（未答复 = 晚于最近一次答复，见
    // staff_note::unanswered_n）；告警面没有追问，三列恒 0 / NULL，排序不变。
    // 状态列按面静态选列：告警只认 alert_state（0582），用户来信只认 answered。
    // 不把两列包进同一个 CASE 表达式——那会让 alert_state 上的部分索引失效。
    let state_col = if alerts {
        "s.alert_state"
    } else {
        "s.answered"
    };
    let filt = format!(
        "FROM staffmessages s \
         LEFT JOIN users u ON u.id = s.user_id \
         LEFT JOIN users a ON a.id = s.answered_by \
         LEFT JOIN users n ON n.id = s.assigned_to \
         LEFT JOIN LATERAL ( \
             SELECT count(*) AS note_n, max(m.created_at) AS note_at, \
                    count(*) FILTER ( \
                        WHERE s.last_answer_at IS NULL \
                           OR m.created_at > s.last_answer_at \
                    ) AS note_pending, \
                    (array_agg(m.body ORDER BY m.id DESC))[1] AS last_body \
             FROM staffmessage_notes m \
             WHERE m.staffmessage_id = s.id) q ON TRUE \
         WHERE CASE WHEN $2 THEN s.permission IS NOT NULL \
                    ELSE s.permission IS NULL END \
           AND ($1::int IS NULL OR {state_col} = $1) \
           AND ($5::text IS NULL OR s.alert_category = $5) \
           AND ($6::smallint IS NULL OR s.ticket_status = $6) \
           AND (NOT $7::bool OR s.ticket_status IN (0, 1))"
    );
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) {filt}"))
        .bind(state_filter)
        .bind(alerts)
        .bind(limit)
        .bind(offset)
        .bind(cat)
        .bind(status)
        .bind(open)
        .fetch_one(db)
        .await?;
    let rows = sqlx::query_as::<_, StaffMessageRow>(&format!(
        "SELECT s.id, s.user_id, u.username, s.subject, s.body, s.answered, \
                s.alert_state, \
                a.username AS answered_by, s.answer, s.answered_at, \
                s.last_answer_at, s.permission, s.ticket_status, s.priority, \
                n.username AS assigned_to, s.created_at, \
                COALESCE(q.note_n, 0) AS note_n, \
                COALESCE(q.note_pending, 0) AS note_pending, \
                q.last_body AS note_last_body, \
                q.note_at AS last_note_at \
         {filt} \
         ORDER BY CASE WHEN $2 THEN 0 ELSE s.answered END ASC, \
                  CASE WHEN $2 THEN NULL \
                       ELSE COALESCE(q.note_at, s.created_at) END DESC, \
                  s.id DESC LIMIT $3 OFFSET $4"
    ))
    .bind(state_filter)
    .bind(alerts)
    .bind(limit)
    .bind(offset)
    .bind(cat)
    .bind(status)
    .bind(open)
    .fetch_all(db)
    .await?;
    // facets：同 WHERE 去掉 cat（$5 置 NULL），按类分组；只在告警面算
    let facets: Vec<CatCount> = if alerts {
        sqlx::query_as::<_, CatCount>(&format!(
            "SELECT s.alert_category AS cat, count(*) AS n {filt} \
             GROUP BY s.alert_category ORDER BY count(*) DESC, s.alert_category"
        ))
        .bind(state_filter)
        .bind(alerts)
        .bind(limit)
        .bind(offset)
        .bind::<Option<&str>>(None)
        .bind::<Option<i16>>(None)
        .bind(false)
        .fetch_all(db)
        .await?
    } else {
        Vec::new()
    };
    Ok((rows, total, facets))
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
/// 0582 起只认独立状态列 `alert_state = 0`（不再借用 answered）。
pub async fn pending_alerts(db: &PgPool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM staffmessages \
         WHERE alert_state = 0 AND permission IS NOT NULL",
    )
    .fetch_one(db)
    .await
}

/// 员工待办总数（SSE 帧的 staff 字段，顶栏常驻指示器）：未答复用户来信 +
/// 待处理举报 + 待处理系统告警，三项口径与 /me/badges 的
/// staff.{staffbox,reports,alerts} 一致。一条 SQL 算完，15s 一查。
pub async fn pending_staff_duty(db: &PgPool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar::<_, i64>(
        "SELECT \
           (SELECT count(*) FROM staffmessages \
            WHERE answered = 0 AND permission IS NULL) \
         + (SELECT count(*) FROM reports WHERE status = 0) \
         + (SELECT count(*) FROM staffmessages \
            WHERE alert_state = 0 AND permission IS NOT NULL)",
    )
    .fetch_one(db)
    .await
}
