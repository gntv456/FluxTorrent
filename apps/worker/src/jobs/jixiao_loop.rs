//! 绩效结算逐行结算循环（0106）。
//! 从 jobs.rs/jixiao.rs 按域拆出——登记行的事务推进与发薪都在此。

use sqlx::PgPool;

/// 逐行结算上一期 admin 登记行：状态推进与发薪同事务（崩溃整体回滚）。
pub(crate) async fn jixiao_settle_loop(
    db: &PgPool,
    pending: Vec<PendingClaim>,
    prev: &str,
    site_step: i64,
    site_pct: i64,
) -> anyhow::Result<u64> {
    let mut done: u64 = 0;
    for p in &pending {
        let mut tx = db.begin().await?;

        // 用户当前指标（期末值；基线 = 登记行 base_*，期初快照表缺它兜底——
        // 与 API compute_metrics 同优先级：快照表为主，这里登记行在期内必然存在，
        // 且结算时快照表写的是「下期」，本期基线只能来自登记行/上期快照）
        let cur_vals: Option<(i64, i64, i64)> = sqlx::query_as(
            "SELECT u.uploaded, u.uploaded, \
                    (SELECT count(*) FROM torrents tr \
                     WHERE tr.owner_id = u.id AND tr.approval_status = 1) \
             FROM users u WHERE u.id = $1",
        )
        .bind(p.user_id)
        .fetch_optional(&mut *tx)
        .await?;
        let Some((uploaded_now, _dup, uploads_now)) = cur_vals else {
            // 用户已删：登记行作废不结算（不扣不发，keep 事实行）
            sqlx::query(
                "UPDATE jixiao_claims SET status = 3, \
             settled_at = now() WHERE id = $1",
            )
            .bind(p.id)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            continue;
        };
        let seed_seconds_now: i64 = sqlx::query_scalar(
            "SELECT COALESCE(sum(seeded_seconds),0)::bigint FROM \
             snatches WHERE user_id = $1",
        )
        .bind(p.user_id)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        let seed_hours =
            ((seed_seconds_now - p.base_seed_seconds).max(0)) / 3600;
        let uploads_delta = (uploads_now - p.base_uploads).max(0);
        let uploaded_delta = (uploaded_now - p.base_uploaded).max(0);
        let seed_days: i64 = sqlx::query_scalar(
            "SELECT count(DISTINCT date_trunc('day', s.last_seen_at)) \
             FROM snatches s \
             WHERE s.user_id = $1 \
               AND to_char(s.last_seen_at, 'YYYY-MM') = $2 AND s.seeding",
        )
        .bind(p.user_id)
        .bind(&prev)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        let seeding_count: i64 = sqlx::query_scalar(
            "SELECT count(DISTINCT torrent_id) FROM snatches WHERE \
             user_id = $1 AND seeding",
        )
        .bind(p.user_id)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        let seed_size: i64 = sqlx::query_scalar(
            "SELECT COALESCE(sum(t.size),0)::bigint \
             FROM snatches s JOIN torrents t ON t.id = s.torrent_id \
             WHERE s.user_id = $1 AND s.seeding",
        )
        .bind(p.user_id)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        let (up_month, down_month): (i64, i64) = sqlx::query_as(
            "SELECT COALESCE(sum(delta_up),0)::bigint, \
                    COALESCE(sum(delta_down),0)::bigint \
             FROM traffic_ledger \
             WHERE user_id = $1 AND to_char(window_start, 'YYYY-MM') = $2",
        )
        .bind(p.user_id)
        .bind(&prev)
        .fetch_optional(&mut *tx)
        .await?
        .unwrap_or((0, 0));
        let ops: i64 = sqlx::query_scalar(
            // 口径提示（0357 审计归档）：audit_log 超期行会被
            // audit_retain 移入 audit_log_archive（同构 LIKE 表，列全同）。
            // 历史月结算走 UNION 补查（本批销账：原只查活表，跨保留期
            // 的历史月 ops 恒 0）；活表 + 归档表合并（同一行只会
            // 在其中一张表，UNION ALL 即可）。
            "SELECT count(*) FROM (\
             SELECT created_at FROM audit_log WHERE actor_id = $1 \
               AND to_char(created_at, 'YYYY-MM') = $2 \
             UNION ALL \
             SELECT created_at FROM audit_log_archive WHERE actor_id = $1 \
               AND to_char(created_at, 'YYYY-MM') = $2) t",
        )
        .bind(p.user_id)
        .bind(&prev)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        // 平均做种时长（NP Exam 口径）：时长差值 ÷ 期内有做种活动的
        // 种子数（无则 1）——与 API compute_metrics 逐字同口径
        let active_seed_torrents: i64 = sqlx::query_scalar(
            "SELECT count(DISTINCT torrent_id) FROM snatches \
             WHERE user_id = $1 AND to_char(last_seen_at, 'YYYY-MM') = $2 \
               AND seeding",
        )
        .bind(p.user_id)
        .bind(&prev)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);
        let avg_seed_hours = seed_hours / active_seed_torrents.max(1);
        // 火花增量（当月正向流水合计）——与 API compute_metrics 同构
        let spark_delta: i64 = sqlx::query_scalar(
            "SELECT COALESCE(sum(amount),0)::bigint FROM spark_ledger \
             WHERE user_id = $1 AND amount > 0 \
               AND to_char(created_at, 'YYYY-MM') = $2",
        )
        .bind(p.user_id)
        .bind(&prev)
        .fetch_one(&mut *tx)
        .await
        .unwrap_or(0);

        // 与 API compute_metrics 同键集合（结算快照留全量，判定只读 min_requirements）。
        // 契约：本 json! 的键集 ⊇ JIXIAO_METRIC_KEYS 白名单（tests 侧锁定），
        // 否则配了白名单键的岗位在结算时永远判不达标（三键缺失事故的防复发闸）。
        let metrics = serde_json::json!({
            "uploaded": up_month.max(uploaded_delta),
            "downloaded": down_month, "uploads": uploads_delta,
            "seeding_count": seeding_count, "seed_size": seed_size,
            "seed_size_tb": seed_size / 1_099_511_627_776,
            "seed_hours": seed_hours, "seed_days": seed_days, "ops": ops,
            "avg_seed_hours": avg_seed_hours,
            "seed_points_delta": seed_hours, // 1 积分 = 1 小时做种
            "spark_delta": spark_delta,
        });

        // 达标判定：min_requirements 全部满足（与 /jixiao/claim 同口径）
        let mut all_ok = true;
        if let Some(reqs) = p.min_requirements.as_object() {
            for (k, v) in reqs {
                let required = v.as_i64().unwrap_or(0);
                if required > 0
                    && metrics.get(k).and_then(|x| x.as_i64()).unwrap_or(0)
                        < required
                {
                    all_ok = false;
                    break;
                }
            }
        }

        if all_ok {
            // 发薪分支外移（jixiao_pay，绩效完善批拆件）：
            // 加成 → CAS 推进 → 幂等入账 → PM，全部跑在本事务上
            let paid = super::jixiao_pay::pay_qualified(
                &mut tx, db, p, &metrics, site_step, site_pct, &prev,
            )
            .await?;
            if !paid {
                tx.rollback().await?;
                continue;
            }
        } else {
            let upd = sqlx::query(
                "UPDATE jixiao_claims SET status = 2, settled_at = now(), metrics_at_settle = $2, \
                        metrics_snapshot = metrics_snapshot || '{\"settle_by\":\"worker\"}'::jsonb \
                 WHERE id = $1 AND settled_at IS NULL AND status = 0",
            )
            .bind(p.id)
            .bind(&metrics)
            .execute(&mut *tx)
            .await?
            .rows_affected();
            if upd == 0 {
                tx.rollback().await?;
                continue;
            }
            // 平实文案（不羞辱纪律：不指责，只陈述事实 + 收益不受影响的说明）
            let _ = sqlx::query(
                "INSERT INTO messages (sender_id, receiver_id, \
                 subject, body) VALUES (NULL, $1, $2, $3)",
            )
            .bind(p.user_id)
            .bind("绩效考核本期未达标")
            .bind(format!(
                "你本期（{}）的「{}」考核未达到岗位指标，本期工资未发放。\
                 你已产生的做种/上传收益不受影响，下期继续。",
                prev, p.name
            ))
            .execute(&mut *tx)
            .await;
        }

        tx.commit().await?;
        done += 1;
    }

    Ok(done)
}

#[derive(sqlx::FromRow)]
pub(crate) struct PendingClaim {
    pub(crate) id: i64,
    pub(crate) user_id: i64,
    pub(crate) type_id: i64,
    pub(crate) name: String,
    pub(crate) base_pay: i64,
    pub(crate) min_requirements: serde_json::Value,
    /// 岗位级加成配置（0106：admin 表单写入；缺省回落全站配置）
    #[sqlx(default)]
    pub(crate) bonus_rules: serde_json::Value,
    /// 登记时定的薪（2026-12-07 薪资实测缺口①）：>0 时优先于岗位 base_pay，
    /// 与 API 自领口同口径；0 = 批量登记缺省/旧数据，回落岗位底薪
    pub(crate) amount: i64,
    pub(crate) base_seed_seconds: i64,
    pub(crate) base_uploaded: i64,
    pub(crate) base_uploads: i64,
}

impl PendingClaim {
    /// 本期实发基数：登记定薪优先，回落岗位底薪（结算口唯一真值源）
    pub(crate) fn pay_base(&self) -> i64 {
        if self.amount > 0 {
            self.amount
        } else {
            self.base_pay
        }
    }
}
