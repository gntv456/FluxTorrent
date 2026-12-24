//! 脏用户集与家族聚合的 SQL 拼接（2026-12-24 从 `risk_score.rs` 拆出）。
//!
//! 拆出理由：`risk_score.rs` 曾顶在行数基线（421）零余量，而「退出评分归零」
//! 的修复需要在主流程里多几行。这段只做字符串组装、不含业务判断，是文件里
//! 最独立的一块。
//!
//! 口径：
//! - 增量轮（`full=false`）：有新证据 / 有新处置 / 分数行超 1h 未重算的用户。
//!   最后一条是 decay 漂移兜底——去掉它分数会在无新证据时冻结。
//! - 全量轮（`full=true`）：近 90 天有证据的用户 ∪ 全部分数行。
//! - `WHERE {SCORING_FILTER}`：职员 / 停权 / 墓碑不评分（边界的定义与反面
//!   见 `risk_retire.rs`）。

use super::super::risk_retire::SCORING_FILTER;
use super::RECENT_DAYS;

/// 拼「脏用户集 → 按家族聚合」查询。调用方 bind `RECENT_DAYS` 给 `$1`。
///
/// LEFT JOIN cheat_events：脏集中无存活证据的用户也出一行
/// （family='default', hits=0）——这是清零路径，不能漏。
pub(super) fn aggregate_sql(full: bool) -> String {
    let dirty = if full {
        "SELECT c.user_id AS uid FROM cheat_events c \
         WHERE c.last_seen > now() - make_interval(days => $1::int) \
         UNION SELECT r.user_id FROM user_risk_scores r"
    } else {
        "SELECT c.user_id AS uid FROM cheat_events c \
         LEFT JOIN user_risk_scores r ON r.user_id = c.user_id \
         WHERE c.last_seen > now() - make_interval(days => $1::int) \
           AND (r.user_id IS NULL OR c.last_seen > r.updated_at \
                OR c.resolved_at > r.updated_at) \
         UNION \
         SELECT r.user_id FROM user_risk_scores r \
         WHERE r.updated_at < now() - interval '1 hour'"
    };
    format!(
        "WITH dirty AS ({dirty}) \
         SELECT d.uid, \
                CASE \
                  WHEN c.agent LIKE 'ghost:%' THEN 'ghost' \
                  WHEN c.agent LIKE 'speed:%' THEN 'speed' \
                  WHEN c.agent LIKE 'reset:%' THEN 'reset' \
                  WHEN c.agent LIKE 'corr:%' THEN 'corr' \
                  WHEN c.agent LIKE 'xreport_over:%' THEN 'xreport_over' \
                  WHEN c.agent LIKE 'nearcap:%' THEN 'nearcap' \
                  WHEN c.agent LIKE 'deal:%' THEN 'self_deal' \
                  WHEN c.agent = 'down_under' THEN 'down_under' \
                  WHEN c.agent = 'bitthief' THEN 'bitthief' \
                  ELSE 'default' \
                END AS family, \
                COALESCE(SUM(c.hits), 0)::bigint AS hits, \
                COALESCE(EXTRACT(EPOCH FROM (now() - MAX(c.last_seen))) \
                   ::float8 / 86400.0, 0.0) AS days \
         FROM dirty d \
         JOIN users u ON u.id = d.uid \
         LEFT JOIN cheat_events c ON c.user_id = d.uid \
           AND c.resolved_at IS NULL \
           AND c.last_seen > now() - make_interval(days => {RECENT_DAYS}) \
         WHERE {SCORING_FILTER} \
         GROUP BY d.uid, family"
    )
}
