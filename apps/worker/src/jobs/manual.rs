//! 手动触发（0218 G7）：面板「执行」= 入队 job_triggers，worker 在 60s tick 认领。
//! 关键：run_named 分派到 **worker 本体**（与定时同一函数），并在 with_lock 下执行
//! （同一把 advisory 锁）——不再复刻 SQL，口径与定时永不漂移。

use super::*;
use sqlx::PgPool;

/// 单任务分派：返回给面板看的结果摘要（影响行数等）。
pub(crate) async fn run_named(
    db: &PgPool,
    redis: &mut redis::aio::ConnectionManager,
    name: &str,
) -> anyhow::Result<String> {
    Ok(match name {
        "expire_promotions" => n(expire_promotions(db).await?),
        "magic_pool_promo" => n(magic_pool_promo(db).await?),
        // 1ede84ff 把这三条登记进了 catalog（面板因此看得见、给按钮），
        // 但分派臂一直没补 ⇒ 点「执行」永远拿「未知任务 X」。接的是 worker
        // 本体同一函数（文件头 G7 的口径），不是第二份 SQL。
        "announce_site_promos" => n(announce_site_promos(db).await?),
        "preserve_exit" => n(preserve_exit(db).await?),
        "consume_announce" => n(consume_announce(db, redis).await?),
        "consume_agent_blocks" => n(consume_agent_blocks(db, redis).await?),
        "consume_xreport" => n(consume_xreport(db, redis).await?),
        "backfill_pieces_hash" => n(backfill_pieces_hash(db).await?),
        "sweep_stale_peers" => n(sweep_stale_peers(db).await?),
        "collect_milestones" => n(collect_milestones(db).await?),
        "hr_enforce" => d(hr_enforce(db).await?),
        "hr_warn_ladder" => n(hr_warn_ladder::run(db).await?),
        // backtest 返回 run id（i64），而 n() 要 u64 —— 取 max(0) 兜住
        // 「未来版本号」这类负值，避免面板上显示一个无意义的巨数。
        "risk_backtest" => n(risk_backtest::backtest(
            db,
            env_i("BACKTEST_FROM", 1),
            env_i("BACKTEST_TO", 2),
            env_i("BACKTEST_DAYS", 90),
        )
        .await?
        .max(0) as u64),
        "hr_punish" => d(hr_punish(db).await?),
        "class_auto_adjust" => d(class_auto_adjust(db).await?),
        "preserve_seed" => n(preserve_seed(db).await?),
        "task_settle" => n(crate::task_jobs::task_settle(db).await?),
        "exam_assign" => n(crate::task_jobs::exam_assign(db).await?),
        "medal_seeding_bridge" => {
            n(crate::jobs::medal_achv::record_seeding_hours(db).await?)
        }
        "medal_threshold" => {
            n(crate::jobs::medal_achv::threshold_sweep(db).await?)
        }
        "medal_backfill" => {
            n(crate::jobs::medal_achv::medal_backfill(db).await?)
        }
        "shop_fulfill_recover" => {
            n(crate::jobs::shop_fulfill::recover(db).await?)
        }
        "lottery_settle" => n(lottery_settle_due(db).await?),
        "flx_settle" => n(fixed_lottery_settle_due(db).await?),
        "flx_fulfill" => n(fixed_lottery_fulfill_due(db).await?),
        "flx_claim_expire" => n(fixed_lottery_claim_expire(db).await?),
        "bank_daily" => {
            crate::bank_jobs::bank_daily(db).await;
            d(())
        }
        "seeding_reward" => {
            let secs = stale_peer_threshold_secs(db).await;
            n(seeding_reward(db, secs).await?)
        }
        "traffic_reward" => n(traffic_reward(db).await?),
        "purge_old_login_events" => n(purge_old_login_events(db).await?),
        // 0295（运营轮 P1-1/P1-6）：这两条此前只在 run.rs 的定时 tick 里，
        // 目录/分派少了一边——usage_stats 在面板可见但手触永远「未知任务」，
        // request_expire 干脆不在目录里，面板看不见也不能手触。
        "usage_stats" => d(usage_stats_report(db).await?),
        "request_expire" => n(request_expire(db).await?),
        "ratio_watch" => n(ratio_watch(db).await?),
        "dormant_mark" => n(dormant_mark(db).await?),
        "wishlist_notify" => n(wishlist_notify(db).await?),
        "highspeed_tag" => n(highspeed_tag(db).await?),
        "resurrection_settle" => n(resurrection_settle(db).await?),
        "social_team_settle" => n(social_team_settle(db).await?),
        "social_team_expire" => n(social_team_expire(db).await?),
        "jixiao_settle" => n(jixiao_settle(db).await?),
        // 月度契约结算（0424）：tick1d 早已在跑（job:contract_settle 同一把锁），
        // 手触缺臂——面板「执行」下去只得到「未知任务」。
        "contract_settle" => n(contract_settle(db).await?),
        // 0496 每日在种采样：hour_jobs 在跑，手触供站长即时补一拍。
        "contract_sample" => n(contract_sample(db).await?),
        // 0503 新人生命周期跟进
        "onboarding_followup" => n(onboarding_followup(db).await?),
        "lifecycle_touch" => n(lifecycle_touch(db).await?),
        "arcade_week_prize" => n(arcade_week_prize(db).await?),
        "contest_settle" => n(contest_settle(db).await?),
        "preserve_settle" => n(preserve_settle(db).await?),
        "preserve_free_promo" => {
            let (add, del) = preserve_free_promo(db).await?;
            format!("补挂/续期 {add} / 撤销 {del}")
        }
        "funding_settle" => n(funding_settle(db).await?),
        "refundable_settle" => n(refundable_settle(db).await?),
        "achievement_grant" => n(achievement_grant(db).await?),
        "game_coupons" => n(grant_food_coupons(db).await?),
        "subreq_sweep" => d(subreq_sweep(db).await?),
        "subawards" => d(subawards_build(db).await?),
        "subcert_sweep" => {
            let (off, on) = subcert_sweep(db).await?;
            format!("撤销 {off} / 授予 {on}")
        }
        "medal_expiry_notice" => n(notify_expiring_medals(db).await?),
        "expire_medals" => n(expire_medals(db).await?),
        "expire_invites" => n(expire_invites(db).await?),
        "purge_expired_tokens" => n(purge_expired_tokens(db).await?),
        "purge_runtime_logs" => n(purge_runtime_logs(db).await?),
        // 0357 审计归档此前只在 run.rs 的 hour_tick 里：目录与手触两边都缺，
        // 面板看不见、站长也无法手动补跑（同 0295 usage_stats 的形状）。
        "audit_retain" => d(audit_retain_tick(db, redis).await?),
        "dlq_watch" => n(dlq_watch(db, redis).await?),
        "cheat_audit" => n(cheat_audit(db).await?),
        "cheat_enforce" => n(cheat_enforce(db).await?),
        // 0368 M2：增量/全量两个口径分手触，面板可分别补跑
        "risk_score" => n(risk_score_tick(db).await?),
        "risk_score_daily" => n(risk_score_daily(db).await?),
        "reg_cleanup" => n(reg_cleanup(db).await?),
        "collusion_check" => n(collusion_check(db).await?),
        "multi_ip_check" => n(multi_ip_check(db).await?),
        "leak_scan" => n(leak_scan(db).await?),
        "reconcile_diff_alert" => d(reconcile_diff_alert(db).await?),
        "reconcile_snapshots" => d(reconcile_snapshots(db).await?),
        "reconcile_gacha" => d(reconcile_gacha(db).await?),
        "ensure_partitions" => d(ensure_partitions(db).await?),
        // 0400/0404：自动审种与邮件 outbox 此前只在 run.rs 的定时 tick 里，
        // 目录/手触两边都缺——面板看不见积压、站长也无法手动补跑。
        "auto_review" => n(auto_review::auto_review_tick(db).await?),
        "auto_review_digest" => {
            d(auto_review_digest::auto_review_digest(db).await?)
        }
        "spark_merkle" => n(spark_merkle_daily(db).await?),
        "mail_outbox" => n(mail_outbox::mail_outbox_drain(db).await?),
        // 0487：IYUU 辅种查重此前只在 hour_jobs 定时里，手触缺臂——站长
        // 配好凭据后没法立即跑一轮（要等下一个整点），首次冷启动尤其憋。
        "iyuu_refresh" => n(iyuu_refresh(db, redis.clone()).await?),
        // 0487 配套：辅种缓存死行清理的手触臂（catalog 已登记，缺这枝
        // 面板点「执行」只会得到「未知任务」）
        "iyuu_orphan_sweep" => n(iyuu_orphan_sweep(db).await?),
        other => anyhow::bail!("未知任务 {other}"),
    })
}

fn n(v: u64) -> String {
    format!("影响 {v} 行")
}

fn d(_: ()) -> String {
    "完成".to_string()
}

/// 认领队列（60s tick 调用）：回收中断行 → 取最多 3 条待执行 → 交给 TaskSet 收口。
/// spawn 而非 await：单个长任务（银行结息等）不拖住整个调度循环；
/// 停机位（0224 G30）置位后不再认领，在跑任务由 shutdown::TaskSet::drain 等待。
pub(crate) async fn poll_manual_triggers(
    db: &PgPool,
    redis: &redis::aio::ConnectionManager,
    tasks: &mut crate::shutdown::TaskSet,
) {
    if crate::shutdown::shutting_down() {
        return;
    }
    // 中断回收：worker 崩溃/重启留下的 running 行 30 分钟后判失败（面板不转圈）。
    // 多实例注记：只回收非本实例认领且超时的行——本实例在跑的任务（claimed_by
    // 相同）可能只是慢，交由其自身结束写回（附录 D2 已知边界：>30min 的慢任务
    // 仍会被他实例标 failed，待 A 实测后再决定是否引入心跳/租约）。
    let me = crate::shutdown::instance_tag();
    let _ = sqlx::query(
        "UPDATE job_triggers SET status = 'failed', ok = false, \
         finished_at = now(), result = 'worker 中断（超时回收）' \
         WHERE status = 'running' \
         AND started_at < now() - interval '30 minutes' \
         AND (claimed_by = '' OR claimed_by <> $1)",
    )
    .bind(&me)
    .execute(db)
    .await;
    // 认领（0224 G30）：FOR UPDATE SKIP LOCKED——两实例并发认领同一批 pending 时
    // 各自拿不重叠的行，输家不再把行写成「另一实例正在跑」的假失败（入队侧的
    // 「多实例不重复排队」只管入队，管不到认领）。claimed_by 记认领实例。
    let claimed: Vec<(i64, String)> = sqlx::query_as(
        "UPDATE job_triggers SET status = 'running', started_at = now(), \
         claimed_by = $1 \
         WHERE id IN (SELECT id FROM job_triggers WHERE status = 'pending' \
         ORDER BY id LIMIT 3 FOR UPDATE SKIP LOCKED) RETURNING id, job",
    )
    .bind(&me)
    .fetch_all(db)
    .await
    .unwrap_or_default();
    for (id, job) in claimed {
        let (db2, mut r2) = (db.clone(), redis.clone());
        tasks.spawn(async move {
            let key = format!("job:{job}");
            let (status, ok, result) =
                match run_guarded(&db2, &mut r2, &key, &job).await {
                    Ok(note) => ("done", true, note),
                    Err(e) => ("failed", false, format!("{e:#}")),
                };
            let _ = sqlx::query(
                "UPDATE job_triggers SET status = $2, ok = $3, \
                 finished_at = now(), result = $4 WHERE id = $1",
            )
            .bind(id)
            .bind(status)
            .bind(ok)
            .bind(&result)
            .execute(&db2)
            .await;
        });
    }
}

/// 模块关/他实例在跑 → 明确失败原因（而不是像定时路径那样静默跳过）
async fn run_guarded(
    db: &PgPool,
    redis: &mut redis::aio::ConnectionManager,
    key: &str,
    job: &str,
) -> anyhow::Result<String> {
    if let Some(module) = job_module(key) {
        if !module_on(db, module).await {
            anyhow::bail!("模块已关闭（{module}），未执行");
        }
    }
    match with_lock(db, key, run_named(db, redis, job)).await {
        Some(note) => Ok(note),
        None => anyhow::bail!(
            "未执行：锁未抢到（另一实例在跑同任务，或连接池繁忙——见 worker 日志）"
        ),
    }
}

/// 从环境读一个整数（手动触发口用；面板走 api 侧的专用端点）。
fn env_i(k: &str, default: i32) -> i32 {
    std::env::var(k)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}
