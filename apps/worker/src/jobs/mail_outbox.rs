//! mail_outbox 消费轮（0404/0497）：从 mail_out.rs 拆出——行数门禁。
//! 认领-退避重试-死信告警-单用户频控（0497）都在本文件。
//!
//! 多 worker 安全（2026-12-12 审计重写）：两站线上都是 3 个 worker 进程
//! （worker / worker-announce / worker-announce2）。旧写法「SELECT … FOR
//! UPDATE SKIP LOCKED」走的是池连接上的 `fetch_all(db)`——没有事务，语句
//! 一结束行锁就释放，三个 worker 每轮捞到**同一批行各发一遍**；发完的
//! `sent_at` 更新还被 `let _ =` 吞掉，已发出的信下一轮再发。现在改成：
//! ① 认领 = 一条原子 `UPDATE … RETURNING`：挑行、`attempts+1`、并把
//!    `last_attempt_at` 推到未来一段**租期**，一步完成。别的 worker 的
//!    退避谓词立刻看不到这一行——互斥完全靠这个租期（表里没有「已认领」
//!    列，租期复用 `last_attempt_at`，不需要迁移）。
//! ② `sent_at` 用一条带 `sent_at IS NULL` 条件的原子 UPDATE 写入，失败
//!    出声、不再 `let _ =` 吞掉。
//! 发送进程崩溃时租期仍在；到期后行被重新捞起。`attempts` 在**认领时**
//! 就 +1（旧写法是发完才加）：所以一轮内最多被认领 MAX_ATTEMPTS 次，
//! 第 MAX_ATTEMPTS 次失败即落死信——上限语义与旧版一致。发送失败则把
//! `last_attempt_at` 拉回 now() 当退避基准。

use super::mail_out::{
    contact_reply_to, send_via_smtp, site_scope, smtp_config,
};
use super::staff_alert::staff_alert_gated;
use sqlx::PgPool;

/// 一轮最多认领多少行（认领即占租期，批量要小）。
const BATCH: i64 = 20;
/// 认领租期：必须大于单封 SMTP 超时 × 批量，否则发送还没结束行就被
/// 别的 worker 捞走。按每封最长 ~20s 估，20 封 = 400s，取 600s。
const LEASE_SECS: i64 = 600;
/// attempts 达到此值停试并落死信告警。
const MAX_ATTEMPTS: i32 = 5;

/// mail_outbox 消费轮（0404）：捞未发送行退避重试。幂等：sent_at
/// 置位即完成；attempts≥5 停试并落死信告警。run.rs 挂 60s 档。
pub(crate) async fn mail_outbox_drain(db: &PgPool) -> anyhow::Result<u64> {
    // 0497 单用户频控：24h 窗口内已投递 ≥ cap 的行本轮跳过（不计
    // 失败、不占重试次数）；cap=0 不限（滚动窗近似，与退避同源）。
    let cap = mail_user_cap(db).await;
    // 原子认领：一条语句完成「挑行 + attempts+1 + 占租期」，并发安全
    // （UPDATE 的行锁保证同一行只会被一个 worker 的 RETURNING 返回）。
    // 退避 = 60s * 2^attempts，由 WHERE 谓词表达；last_attempt_at 同时
    // 是退避基准与租期闸——在租期内的行对其它 worker 不可见。
    let rows: Vec<(i64, String, String, String, Option<String>)> =
        sqlx::query_as(
            "WITH pick AS ( \
                 SELECT o.id FROM mail_outbox o \
                 WHERE o.sent_at IS NULL AND o.attempts < $3 \
                   AND (o.last_attempt_at IS NULL OR o.last_attempt_at < \
                        now() - make_interval(secs => 60 * power(2, \
                             o.attempts)::int8)) \
                   AND ($1 = 0 OR (SELECT count(*) FROM mail_outbox x \
                         WHERE x.user_id = o.user_id AND x.sent_at \
                           > now() - interval '24 hours') < $1) \
                 ORDER BY o.id LIMIT $2 FOR UPDATE SKIP LOCKED \
             ) \
             UPDATE mail_outbox o \
             SET attempts = o.attempts + 1, \
                 last_attempt_at = now() + make_interval(secs => $4) \
             FROM pick WHERE o.id = pick.id \
             RETURNING o.id, o.to_email, o.subject, o.body, o.html_part",
        )
        .bind(cap)
        .bind(BATCH)
        .bind(MAX_ATTEMPTS)
        .bind(LEASE_SECS)
        .fetch_all(db)
        .await?;
    if rows.is_empty() {
        return Ok(0);
    }
    // 配置读取走池连接（与行锁无关）；SMTP 没配就不进循环——认领已经
    // 占了租期，等租期到期自然重捞，不算失败。
    let Some((url, from)) = smtp_config(db).await else {
        tracing::info!("mail_outbox: SMTP 未配置，待命");
        return Ok(0);
    };
    let (site, _base) = site_scope(db).await;
    let mut sent = 0u64;
    for (id, to, subject, body, html_part) in rows {
        // 三态（0461）：有 html=新行；FLUXMAIL2 前缀=过渡行；否则老行。
        let (text, html) = match &html_part {
            Some(h) if !h.is_empty() => (body, h.clone()),
            _ => {
                let (t, h) = flux_shared::mailtpl::open_envelope(&body);
                if !h.is_empty() {
                    if let Err(e) = sqlx::query(
                        "UPDATE mail_outbox \
                         SET body = $2, html_part = $3 \
                         WHERE id = $1 AND html_part IS NULL",
                    )
                    .bind(id)
                    .bind(&t)
                    .bind(&h)
                    .execute(db)
                    .await
                    {
                        tracing::warn!(
                            id,
                            "mail_outbox: 信封拆解回写失败: {e}"
                        );
                    }
                }
                (t, h)
            }
        };
        let mail = flux_shared::mailtpl::Mail {
            subject,
            text,
            html,
            site: site.clone(),
        };
        let rt = contact_reply_to(db).await;
        let r = send_via_smtp(&url, &from, &to, &mail, rt.as_deref()).await;
        match r {
            Ok(()) => {
                // 标记已发送失败不能再吞（旧写法 `let _ =` ⇒ 已发出的信
                // 下一轮重发）。带 sent_at IS NULL 条件：万一租期已被别的
                // worker 重捞并发出，这里就是空操作，不会覆盖。
                let marked = sqlx::query(
                    "UPDATE mail_outbox SET sent_at = now() \
                     WHERE id = $1 AND sent_at IS NULL",
                )
                .bind(id)
                .execute(db)
                .await;
                match marked {
                    Ok(_) => sent += 1,
                    Err(e) => {
                        // 信已发出但没能记上：租期到期会再发一次。重复
                        // 优于丢信，但必须出声让人能查。
                        tracing::error!(
                            id,
                            "mail_outbox: 已发送但标记失败，将重复投递: {e}"
                        );
                    }
                }
            }
            Err(e) => {
                // 失败也要出声；拉回 last_attempt_at 让退避从现在起算
                // （否则要白等满租期）。attempts 已在认领时 +1。
                let res = sqlx::query_scalar::<_, i32>(
                    "UPDATE mail_outbox SET last_error = $2, \
                     last_attempt_at = now() \
                     WHERE id = $1 RETURNING attempts",
                )
                .bind(id)
                .bind(e.to_string())
                .fetch_one(db)
                .await;
                let attempts = match res {
                    Ok(a) => a,
                    Err(de) => {
                        tracing::warn!(id, "mail_outbox: 记失败原因失败: {de}");
                        continue;
                    }
                };
                if attempts >= MAX_ATTEMPTS {
                    // P-428：死信最该出声，收进唯一出口（组合件：
                    // 无在册职员 warn+0；11-17 收编 24h 主题窗闸防灌箱）。
                    let body = format!(
                        "outbox #{id} 发送 {MAX_ATTEMPTS} 次失败：{e}（收件已脱敏）"
                    );
                    let went = staff_alert_gated(
                        db,
                        "staff_panel",
                        "邮件死信告警",
                        24,
                        &body,
                    )
                    .await;
                    if went {
                        tracing::warn!(id, to, "mail_outbox: 死信告警已发");
                    }
                }
            }
        }
    }
    Ok(sent)
}

/// 0497 单用户邮件日上限（mail_user_daily_cap，缺省 5，clamp 0-1000）。
async fn mail_user_cap(db: &PgPool) -> i64 {
    sqlx::query_scalar(
        "SELECT COALESCE((SELECT value::bigint FROM site_settings \
         WHERE name = 'mail_user_daily_cap'), 5)",
    )
    .fetch_one(db)
    .await
    .unwrap_or(5)
    .clamp(0, 1000)
}
