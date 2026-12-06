//! 成就达成的站内信（自 achv_dormant.rs 抽出，守行数门禁）。
//!
//! 只通知「本轮才落 user_achievements」的行；历史达标行不重复发。
//! 2026-12-07 修复（dev.9）：此前两个缺陷叠加成静默死循环——
//! ① `params` 以 `json!(..).to_string()` 绑定，sqlx 按 TEXT 发送，PG 拒绝
//!    text→jsonb，**每一行都失败**；
//! ② 写入结果被 `let _ =` 丢弃，job 照常报成功；
//! 而幂等判等 `NOT EXISTS（同用户同成就的成就通知）` 依赖「上次发成功的
//! 那条」——从未成功过 ⇒ 条件恒真 ⇒ 每小时把全站重选、重试、再败。
//! 自 2026-12-05 dev.4 起主站每小时约 2330 条 PG ERROR，通知一封没发。

use sqlx::PgPool;

/// 给本轮新授予的成就发站内信。返回成功发出的封数。
///
/// `metric_cols` / `unions`：与授予查询同源的指标 CTE 片段（见
/// achv_dormant 的 metrics_cte / unions_sql）。`due` 只用来圈定达标行。
pub(super) async fn grant_pms(
    db: &PgPool,
    metric_cols: &str,
    unions: &str,
) -> anyhow::Result<usize> {
    let newly: Vec<(i64, String, i64)> = sqlx::query_as(&format!(
        r#"
        WITH metrics AS (
            SELECT u.id AS user_id{metric_cols}
            FROM users u WHERE u.status < 2
        ),
        m AS (
            {unions}
        ),
        due AS (
            SELECT m.user_id, d.id AS def_id
            FROM m JOIN achievement_defs d
              ON d.metric = m.metric AND m.val >= d.threshold
        )
        SELECT ua.user_id, d.code, d.reward_sparks
        FROM user_achievements ua
        JOIN achievement_defs d ON d.id = ua.def_id
        WHERE (ua.user_id, ua.def_id) IN (SELECT user_id, def_id FROM due)
        AND ua.granted_at >= (
            -- 只发「本轮才落 user_achievements」的行。granted_at 是插入那一刻
            -- 的 now()；本轮开始时刻由调度框架 mark_start 先于 job 函数体写入
            -- job_status.last_started_at（locks.rs），两者相比即得本轮新授予。
            --
            -- 为什么必须收紧到「本轮」：通知全败期间所有达标行的「已发通知」
            -- 都不存在，若只按 NOT EXISTS 判等，修复后第一轮会把积压的全站
            -- 通知一次补发。站长拍板（2026-12-07）：不补发，只发今后达成的。
            -- 已知取舍：job 中途超时/失败时，那一轮末尾已授予但没来得及发信
            -- 的行会漏发（方向是少发，不是轰炸）。
            -- job_status 无此行时子查询为 NULL ⇒ 全部过滤 ⇒ 0 封（同样安全）。
            SELECT js.last_started_at FROM job_status js
            WHERE js.job = 'achievement_grant'
        )
        AND NOT EXISTS (
            -- 0552：幂等判等从 body LIKE 全表扫改为 params->>'def_code'
            -- 结构化等值（部分索引 idx_messages_achievement_pm 盖住）。
            -- 旧写法文案改一字即永久重发，且 messages 涨后线性劣化。
            SELECT 1 FROM messages msg
            WHERE msg.receiver_id = ua.user_id
              AND msg.subject = '成就达成'
              AND msg.params->>'def_code' = d.code
        )
        "#,
        metric_cols = metric_cols,
        unions = unions
    ))
    .fetch_all(db)
    .await?;
    let mut sent = 0usize;
    for &(uid, ref code, reward) in &newly {
        // ⚠ params 必须在 SQL 里用 jsonb_build_object 构造（同 requests/bid.rs
        // 的写法）：类型由数据库保证，不经 Rust 侧字符串。
        let ins = sqlx::query(
            "INSERT INTO messages (sender_id, receiver_id, \
             subject, body, params) VALUES (NULL, $1, $2, $3, \
             jsonb_build_object('def_code', $4::text))",
        )
        .bind(uid)
        .bind("成就达成")
        .bind(format!(
            "恭喜达成成就「{code}」！奖励 {reward} 魔力已入账。"
        ))
        .bind(&code)
        .execute(db)
        .await;
        // 写失败必须出声：成就通知是「达标即应达」的用户可见承诺，
        // 静默丢弃正是上次事故的另一半原因。
        if let Err(e) = ins {
            tracing::error!(
                user = uid,
                code = %code,
                error = %e,
                "achievement pm insert failed"
            );
        } else {
            sent += 1;
        }
    }
    if !newly.is_empty() {
        tracing::info!(
            n = sent,
            total = newly.len(),
            "achievement pms granted"
        );
    }
    Ok(sent)
}

#[cfg(test)]
mod fixture;
#[cfg(test)]
mod live;
#[cfg(test)]
mod tests;
