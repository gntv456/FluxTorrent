//! 贷款计息与逾期处理：正常期计息、逾期罚息、自动扣款、到期提醒。

use sqlx::PgPool;

/// 贷款正常期计息：只计提不并本金（结清时一次收），记明细；截止 min(今天, 到期日)。
/// 0554 起按年化计息：ceil(剩余本金 × annual_rate_bp × 天数 / (10000 × 365))，
/// 与 api 侧 economy::loan_interest_annual 同口径；daily_rate_bp 仅作过渡列。
pub async fn bank_loan_interest(db: &PgPool) -> anyhow::Result<u64> {
    let res = sqlx::query(
        r#"
        WITH due AS (
            SELECT l.id AS loan_id, l.user_id, l.remaining, l.annual_rate_bp, l.last_interest_date,
                   l.created_at,
                   LEAST(CURRENT_DATE, l.due_at::date) AS end_date
            FROM bank_loans l
            WHERE l.status = 'active'
              AND COALESCE(l.last_interest_date, (l.created_at::date - 1)) < LEAST(CURRENT_DATE, l.due_at::date)
        ),
        calc AS (
            SELECT d.loan_id, d.user_id, d.annual_rate_bp,
                   -- 向上取整防逃息（与 loan_interest_annual 同口径）
                   (d.remaining * d.annual_rate_bp *
                     (d.end_date - COALESCE(d.last_interest_date, (d.created_at::date - 1))) + 3649999) / 3650000 AS interest
            FROM due d
        ),
        upd AS (
            UPDATE bank_loans l
            SET accrued_interest = l.accrued_interest + c.interest,
                last_interest_date = LEAST(CURRENT_DATE, l.due_at::date)
            FROM calc c
            WHERE l.id = c.loan_id AND c.interest > 0
            RETURNING l.id
        )
        INSERT INTO bank_interest_records (user_id, kind, reference_id, amount, rate_bp)
        SELECT c.user_id, 'loan', c.loan_id, -c.interest, c.annual_rate_bp
        FROM calc c JOIN upd ON upd.id = c.loan_id
        "#,
    )
    .execute(db)
    .await?;
    Ok(res.rows_affected())
}

/// 逾期罚息：逾期后每日按罚息率计息并并入本金（与火花口径一致）。
/// 逾期超 term_days 一半仍未结清的贷款翻转为 defaulted（schema 声明的状态；
/// 修复前永远停在 active，API 侧无法区分正常/逾期贷款）。
///
/// 2026-12-08 修「翻成违约即停计」：旧条件只写 `status = 'active'`，而本语句
/// 末尾的 defaulted CTE 会把严重逾期的行翻成 'defaulted' ⇒ 翻转后再也不被
/// 这条捞起，罚息停计（现网 #15 违约后欠款冻结 32 天），而翻转时发给用户的
/// 站内信却写着「将继续按日计罚息」。违约本身就是逾期，必须继续计罚息。
pub async fn bank_overdue_penalty(db: &PgPool) -> anyhow::Result<u64> {
    let res = sqlx::query(
        r#"
        WITH due AS (
            SELECT id, user_id, remaining, penalty_rate_bp,
                   -- P-89：NULL 游标按到期日起算（该行正常计息止于 due，
                   -- 罚息只补逾期段；正常行游标由 loan_interest 维护，无影响）
                   (CURRENT_DATE - COALESCE(last_interest_date, due_at::date)) AS days
            FROM bank_loans
            -- active + defaulted：违约后仍计罚息（修「翻成违约即停计」，见函数注释）
            WHERE status IN ('active', 'defaulted') AND due_at < now()
              AND COALESCE(last_interest_date, due_at::date) < CURRENT_DATE
        ),
        calc AS (
            SELECT id, user_id, penalty_rate_bp,
                   -- 罚息并入本金（欠款方向），与贷款计息同口径向上取整
                   (remaining * penalty_rate_bp * days + 9999) / 10000 AS penalty
            FROM due
        ),
        upd AS (
            UPDATE bank_loans l
            SET remaining = l.remaining + c.penalty,
                last_interest_date = CURRENT_DATE
            FROM calc c
            WHERE l.id = c.id AND c.penalty > 0
            RETURNING l.id
        ),
        ins AS (
            INSERT INTO bank_interest_records (user_id, kind, reference_id, amount, rate_bp)
            SELECT c.user_id, 'loan_penalty', c.id, -c.penalty, c.penalty_rate_bp
            FROM calc c JOIN upd ON upd.id = c.id
            RETURNING reference_id
        ),
        defaulted AS (
            -- 0500 资金通知面：defaulted 翻转必须告知——欠款在涨的静默
            -- 最危险（有 3 天到期预提醒，但翻转后用户以为没事了）。
            -- 必达（资金风险类不过 notice_prefs）。
            UPDATE bank_loans l
            SET status = 'defaulted'
            WHERE l.status = 'active'
              AND l.due_at < now() - make_interval(days => l.term_days / 2)
            RETURNING l.id, l.user_id, l.remaining
        )
        INSERT INTO messages (sender_id, receiver_id, subject, body)
        SELECT NULL, d.user_id, '贷款逾期警示',
               '你的贷款已严重逾期（超过期限一半未结清），状态转为\
                「违约」：剩余欠款 ' || d.remaining || ' 魔力将继续按日计\
                罚息并入本金。请尽快在「银行」页还款止损；长期违约将\
                影响后续贷款额度。'
        FROM defaulted d
        "#,
    )
    .execute(db)
    .await?;
    Ok(res.rows_affected())
}

/// 到期前提醒：贷款 3 天内到期发一次站内信（当日去重靠消息标题 + due_at 匹配）。
/// 审计修复（去重失真）：subject 带贷款 id——旧标题全站同一字符串，NOT EXISTS 按
/// 「该用户当日已有过任意一条到期提醒」去重，多笔贷款同时到期时只提醒第一笔。
/// 改为 `...提醒 #{loan_id}` 且 NOT EXISTS 匹配同 subject 站点日内那封
/// （P-538：旧写法比 UTC 日，同一 UTC 日跨两个站点日会吞掉本日那封）。
pub async fn bank_due_notify(
    db: &PgPool,
    days_before: i32,
) -> anyhow::Result<u64> {
    let res = sqlx::query(
        r#"
        INSERT INTO messages (sender_id, receiver_id, subject, body)
        SELECT NULL, l.user_id, '银行贷款即将到期提醒 #' || l.id,
               format('您的贷款（本金 %s 魔力）将于 %s 到期，当前应结清 %s 魔力（含计提利息），请及时还款以免逾期罚息。',
                      l.amount, to_char(l.due_at, 'YYYY-MM-DD'), l.remaining + l.accrued_interest)
        FROM bank_loans l
        WHERE l.status = 'active'
          AND l.due_at BETWEEN now() AND now() + ($1 || ' days')::interval
          AND NOT EXISTS (
            SELECT 1 FROM messages m
            WHERE m.receiver_id = l.user_id
              AND m.subject = '银行贷款即将到期提醒 #' || l.id
              AND m.created_at >= date_trunc('day', now() AT TIME ZONE
                  'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'
          )
        "#,
    )
    .bind(days_before.to_string())
    .execute(db)
    .await?;
    Ok(res.rows_affected())
}
