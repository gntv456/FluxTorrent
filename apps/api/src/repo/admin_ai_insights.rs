//! AI 助手新增只读任务与代管候选队列取数（0590；SQL 集中在 repo）。
//! 全部只读 SELECT：A 类给分析模型喂上下文，B 类给模型圈定可操作目标集合
//! （执行端会再次用同一批候选 id 做白名单校验，防幻觉 ID 越界）。

use sqlx::PgPool;

pub struct OpsOverview {
    /// 近 7 天（UTC+8 站点日）每日 (日期 mm-dd, 新注册, 新发种)
    pub daily: Vec<(String, i64, i64)>,
    pub approved_torrents: i64,
    pub dead_torrents: i64,
    pub active_users_7d: i64,
    pub pending_reviews: i64,
    pub open_reports: i64,
    pub open_tickets: i64,
    pub open_requests: i64,
    pub uploaded_24h: i64,
    pub downloaded_24h: i64,
}

pub async fn ops_overview(db: &PgPool) -> sqlx::Result<OpsOverview> {
    let daily: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT to_char((d AT TIME ZONE 'Asia/Shanghai')::date, 'MM-DD'), \
         (SELECT count(*) FROM users u WHERE u.created_at >= d \
          AND u.created_at < d + interval '1 day'), \
         (SELECT count(*) FROM torrents t WHERE t.created_at >= d \
          AND t.created_at < d + interval '1 day') \
         FROM generate_series(\
           date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') \
             AT TIME ZONE 'Asia/Shanghai' - interval '6 days', \
           date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') \
             AT TIME ZONE 'Asia/Shanghai', interval '1 day') d",
    )
    .fetch_all(db)
    .await?;
    let t: (i64, i64, i64, i64, i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT \
         (SELECT count(*) FROM torrents WHERE \
          approval_status = 1 AND seeders > 0), \
         (SELECT count(*) FROM torrents WHERE \
          approval_status = 1 AND seeders = 0), \
         (SELECT count(*) FROM users WHERE last_seen_at > \
          now() - interval '7 days'), \
         (SELECT count(*) FROM torrents WHERE approval_status = 0), \
         (SELECT count(*) FROM reports WHERE status = 0), \
         (SELECT count(*) FROM staffmessages WHERE \
          permission IS NULL AND COALESCE(ticket_status, 0) IN (0, 1)), \
         (SELECT count(*) FROM requests WHERE status = 0), \
         COALESCE((SELECT sum(delta_up) FROM traffic_ledger \
          WHERE window_start > now() - interval '24 hours'), 0)::bigint, \
         COALESCE((SELECT sum(delta_down) FROM traffic_ledger \
          WHERE window_start > now() - interval '24 hours'), 0)::bigint",
    )
    .fetch_one(db)
    .await?;
    Ok(OpsOverview {
        daily,
        approved_torrents: t.0,
        dead_torrents: t.1,
        active_users_7d: t.2,
        pending_reviews: t.3,
        open_reports: t.4,
        open_tickets: t.5,
        open_requests: t.6,
        uploaded_24h: t.7,
        downloaded_24h: t.8,
    })
}

/// 未结用户来信（0 新 / 1 处理中），老单优先。
pub async fn open_ticket_rows(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<(i64, String, String, i16)>> {
    sqlx::query_as(
        "SELECT id, subject, left(body, 400), \
         COALESCE(ticket_status, 0)::smallint \
         FROM staffmessages WHERE permission IS NULL \
         AND COALESCE(ticket_status, 0) IN (0, 1) \
         ORDER BY COALESCE(ticket_status, 0) ASC, id ASC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

/// 开放求种（status=0），按悬赏金额降序。
pub async fn open_request_rows(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<(i64, String, i64, i64, i32)>> {
    sqlx::query_as(
        "SELECT r.id, r.title, r.bounty, \
         (SELECT count(*) FROM request_bids b WHERE b.request_id = r.id), \
         GREATEST(0, EXTRACT(DAY FROM now() - r.created_at))::int \
         FROM requests r WHERE r.status = 0 \
         ORDER BY r.bounty DESC, r.created_at ASC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

/// 近 24h ERROR/WARN 按来源与消息前缀聚合（去重后最严重的排前面）。
pub async fn error_log_groups(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<(String, String, String, i64, String)>> {
    sqlx::query_as(
        "SELECT level, COALESCE(source, ''), left(min(message), 240), \
         count(*)::bigint, to_char(max(ts) AT TIME ZONE 'UTC', \
         'YYYY-MM-DD HH24:MI') \
         FROM runtime_logs \
         WHERE ts > now() - interval '24 hours' AND level IN ('ERROR', 'WARN') \
         GROUP BY level, COALESCE(source, ''), left(message, 120) \
         ORDER BY count(*) DESC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

/// 站内搜索热词（按累计命中降序）。
pub async fn top_search_terms(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<(String, i64)>> {
    sqlx::query_as(
        "SELECT term, COALESCE(hits, 0)::bigint FROM search_term_stats \
         ORDER BY COALESCE(hits, 0) DESC, last_at DESC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

// ============ B 类代管候选队列（同时充当白名单 ID 集合） ============

/// 待审种子候选：(id, name, category, small_descr, descr, size)
pub type ReviewCand = (
    i64,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    i64,
);

pub async fn review_candidates(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<ReviewCand>> {
    sqlx::query_as(
        "SELECT t.id, t.name, c.name, t.small_descr, \
         left(t.descr, 700), t.size \
         FROM torrents t LEFT JOIN categories c ON c.id = t.category_id \
         WHERE t.approval_status = 0 ORDER BY t.id ASC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

/// 待裁决举报候选：(举报单 id, torrent_id, 种子名, reason, note)
pub type TrumpCand = (i64, i64, Option<String>, String, String);

pub async fn trump_candidates(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<TrumpCand>> {
    sqlx::query_as(
        "SELECT t.id, t.torrent_id, tor.name, t.reason, left(t.note, 300) \
         FROM torrent_trumps t LEFT JOIN torrents tor ON tor.id = t.torrent_id \
         WHERE t.status = 'pending' ORDER BY t.id ASC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

/// 代管工单候选：(id, subject, body, ticket_status)（0新/1处理中/2已答复未关）
pub async fn agent_ticket_candidates(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<(i64, String, String, i16)>> {
    sqlx::query_as(
        "SELECT id, subject, left(body, 400), \
         COALESCE(ticket_status, 0)::smallint \
         FROM staffmessages WHERE permission IS NULL \
         AND COALESCE(ticket_status, 0) < 3 \
         ORDER BY COALESCE(ticket_status, 0) ASC, id ASC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}

/// 开放反作弊案件候选：(report id, ref_id 用户 id, reason, status, priority, risk)
pub type CheatCand = (i64, i64, String, i16, i16, Option<i32>);

pub async fn cheat_candidates(
    db: &PgPool,
    limit: i64,
) -> sqlx::Result<Vec<CheatCand>> {
    sqlx::query_as(
        "SELECT id, ref_id, left(reason, 240), status, priority, risk_score \
         FROM reports WHERE ref_type = 'cheat' AND status IN (0, 2) \
         ORDER BY priority DESC, COALESCE(risk_score, 0) DESC, id ASC LIMIT $1",
    )
    .bind(limit)
    .fetch_all(db)
    .await
}
