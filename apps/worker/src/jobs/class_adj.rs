//! 保种种子/等级自动调整。
//! 从 jobs.rs 按域拆出。
use super::class_demote::demote_with_notice;
use sqlx::{PgPool, Row};

/// 保种区入区（2026-11-27 站长定稿新口径）：
/// `发布 ≥ preserve_dead_days 天 AND 1 ≤ seeders ≤ preserve_seeders_max`
/// ——保种区救的是「还有人在做种但后继乏力」的温带种，不是死种坟场；
/// 0 做种的死种由拯救区（/resurrections + 濒危预警）承接，不再入区。
/// preserve_dead_days 默认改 3（0084 播种 7，0527 迁移 UPDATE）；
/// preserve_seeders_max 默认 4（0527 播种，clamp 1..=50）。
/// 区内种子由 preserve_enter_promo（jobs/preserve.rs）挂全周期 free 促销
/// ——保种区种子免费；seeders > max 时 preserve_exit 移出并撤促销，
/// 免费随 promotions 行自然到期（出区宽限 3 天，之后恢复原价）。
pub(crate) async fn preserve_seed(db: &PgPool) -> anyhow::Result<u64> {
    let dead_days: i64 = sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings WHERE name = 'preserve_dead_days'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .unwrap_or(3)
    .clamp(1, 365);
    // 出区人数上限（2026-11-27 站长定稿：>4 人即移出保种区）
    let max_seeders: i64 = sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings WHERE name = 'preserve_seeders_max'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .unwrap_or(4)
    .clamp(1, 50);
    let res = sqlx::query(
        r#"
        INSERT INTO seed_preserve (torrent_id)
        SELECT t.id
        FROM torrents t
        WHERE t.approval_status = 1
          AND t.created_at < now() - make_interval(days => $1::int)
          AND t.seeders BETWEEN 1 AND $2::int
          AND NOT EXISTS (SELECT 1 FROM seed_preserve sp
                          WHERE sp.torrent_id = t.id AND sp.exited_at IS NULL)
        ON CONFLICT (torrent_id) DO UPDATE
          SET exited_at = NULL, exit_reason = NULL,
              claimed_by = NULL, claimed_at = NULL, last_settle_at = NULL
          WHERE seed_preserve.exited_at IS NOT NULL
        "#,
    )
    .bind(dead_days as i32)
    .bind(max_seeders as i32)
    .execute(db)
    .await?;
    if res.rows_affected() > 0 {
        tracing::info!(
            n = res.rows_affected(),
            dead_days,
            max_seeders,
            "低做种温带种入保种区（发种≥dead_days 且 1..=max 做种）"
        );
    }
    Ok(res.rows_affected())
}

/// 等级自动升降（class_rules）：达标即升（逐级检查），不达标且 demotable 则降至仍满足的最高级。
/// 0072 晋升待遇：升级时按 class_rules.promo_sparks 发放火花 + 系统消息（NP 升级送邀请口径；
/// 幂等键 class_promo:{user}:{new_class}，用户重复升降只补发差额档不重复入账）。
pub(crate) async fn class_auto_adjust(db: &PgPool) -> anyhow::Result<()> {
    let promoted = sqlx::query(
        r#"
        WITH agg AS (
            -- ZT81（2026-10-02）：两次「每用户各扫一遍 snatches」的相关子查询
            -- 合并为一次分组聚合。原实现 2,068 用户时每轮 4,136 次索引扫描、
            -- 84 万次缓冲访问，且挂在 60s 周期上。
            SELECT user_id,
                   count(*) FILTER (WHERE completed_at IS NOT NULL) AS dl,
                   COALESCE(sum(seeded_seconds), 0) / 3600 AS sh
            FROM snatches GROUP BY user_id
        ),
        seed AS (
            -- 0501 四维：在种体积/颗数（与 class_demote 同源同口径）
            SELECT user_id,
                   COALESCE(sum(t.size), 0)::bigint AS sv,
                   count(*)::bigint AS sc
            FROM snatches s JOIN torrents t ON t.id = s.torrent_id
            WHERE s.seeding
            GROUP BY user_id
        ),
        stats AS (
            SELECT u.id, u.class_id, u.uploaded,
                   COALESCE(a.dl, 0)::bigint AS dl,
                   COALESCE(a.sh, 0)::bigint AS sh,
                   u.downloaded,
                   COALESCE(p.sv, 0)::bigint AS sv,
                   COALESCE(p.sc, 0)::bigint AS sc,
                   -- 分享率万分比；downloaded=0 视为∞（0 下载新号不惩罚）
                   -- 必须 ::bigint：uploaded 是 BIGINT，比率 > 2147483647 bp
                   -- （上传/下载 > 约 21.5 万:1）时 ::int 直接抛 integer out of
                   -- range，而这是一条覆盖全站的 UPDATE ⇒ 整条回滚、升降级停摆。
                   -- 与 gaps_http/classes_public.rs 的 ::bigint 口径对齐。
                   CASE WHEN u.downloaded = 0 THEN 2147483647
                        ELSE (u.uploaded * 10000
                              / NULLIF(u.downloaded, 0))::bigint
                   END AS rbp,
                   EXTRACT(DAY FROM now() - u.created_at)::bigint AS age
            FROM users u LEFT JOIN agg a ON a.user_id = u.id
            LEFT JOIN seed p ON p.user_id = u.id
            WHERE u.class_id < 90
        ),
        target AS (
            -- 0501 四维谓词：NULL = 不参与判定（升级后存量站点行为零变化）
            SELECT s.id, max(r.class_id) AS new_class
            FROM stats s JOIN class_rules r ON
                s.uploaded >= r.min_uploaded AND s.dl >= r.min_download_count AND
                s.sh >= r.min_seed_hours AND s.age >= r.min_account_age_days AND
                (r.min_downloaded IS NULL
                     OR s.downloaded >= r.min_downloaded) AND
                (r.min_seed_volume IS NULL OR s.sv >= r.min_seed_volume) AND
                (r.min_seed_count IS NULL OR s.sc >= r.min_seed_count) AND
                (r.min_ratio_bp IS NULL OR s.rbp >= r.min_ratio_bp)
            GROUP BY s.id
        ),
        promo AS (
            -- 晋升前的真实旧档：UPDATE ... RETURNING 里 u.class_id 已是更新后的
            -- 新值，直接取会拿到 new（旧版因此把奖励区间算成 (new,new] 恒空，
            -- 晋升奖励从不入账——ZT81 R1.6 实测抓到）。先在 CTE 里钉住旧值。
            SELECT u.id, u.class_id AS old_class, t.new_class
            FROM users u JOIN target t ON t.id = u.id
              AND t.new_class > u.class_id
        )
        UPDATE users u SET class_id = p.new_class
        FROM promo p WHERE u.id = p.id
        RETURNING u.id, p.old_class, p.new_class
        "#,
    )
    .fetch_all(db)
    .await?;
    if !promoted.is_empty() {
        tracing::info!(n = promoted.len(), "class promoted");
    }
    // 晋升待遇发放（0072）：promo_sparks > 0 的档位才发；幂等键防重复
    // old_class 来自 promo CTE 钉住的更新前值（见上方 CTE 注释）。
    for row in &promoted {
        let (uid, old_class, new_class): (i64, i32, i32) =
            (row.try_get(0)?, row.try_get(1)?, row.try_get(2)?);
        // 二轮遗留（2026-10-07）：区间求和只看 (old, new]，幂等键只锚 new——
        // 降级再升级（换目标档）会把已领过的中间档再发一遍。改为扣除
        // 「历史已领过的档位」（扫 class_promotion 流水键解析档位）后求和。
        let already: Vec<String> = sqlx::query_scalar(
            "SELECT idempotency_key FROM spark_ledger              WHERE user_id = $1 AND kind = 'class_promotion'",
        )
        .bind(uid)
        .fetch_all(db)
        .await
        .unwrap_or_default();
        let claimed: Vec<i32> = already
            .iter()
            .filter_map(|k| k.rsplit(':').next()?.parse::<i32>().ok())
            .collect();
        let gross: i64 = sqlx::query_scalar(
            "SELECT COALESCE(sum(promo_sparks),0)::bigint FROM class_rules              WHERE class_id > $1 AND class_id <= $2",
        )
        .bind(old_class)
        .bind(new_class)
        .fetch_one(db)
        .await?;
        let dedup: i64 = sqlx::query_scalar(
            // P-326：去重必须只算 (old, new] 区间内的已领档位。旧版把**全部**
            // 历史档位都扣，于是「爬到过高档 → 被降级 → 再爬回来」的人会负数，
            // 而 `reward <= 0` 直接 continue ⇒ 连从未领过的中间档也不发，
            // 且流水不留痕 ⇒ 之后每次晋升都重复同一个减法，奖励永久发不出去。
            // 实测（promo_sparks 临时按 class_id*10、old=3 new=5 claimed={5,8}）：
            // gross=90、旧 dedup=130 ⇒ reward=-40（不发）；带区间界 dedup=50 ⇒ 40。
            "SELECT COALESCE(sum(promo_sparks),0)::bigint FROM class_rules \
             WHERE class_id = ANY($1) AND class_id > $2 AND class_id <= $3",
        )
        .bind(&claimed)
        .bind(old_class)
        .bind(new_class)
        .fetch_one(db)
        .await
        .unwrap_or(0);
        let reward: i64 = gross - dedup;
        if reward <= 0 {
            continue;
        }
        let idem = format!("class_promo:{}:{}", uid, new_class);
        let level_name: String = sqlx::query_scalar(
            "SELECT name FROM class_rules WHERE class_id = $1",
        )
        .bind(new_class)
        .fetch_optional(db)
        .await?
        .unwrap_or_else(|| format!("LV{new_class}"));
        // 三轮遗留（2026-10-07）：流水与余额同事务——旧注释自称「并入同一
        // 事务」但实现是两条 autocommit，崩溃窗内「流水落、余额不加」
        // （靠 2h seeding 重算自愈）。现真正收口：事务内 INSERT 判定 +
        // 无条件 UPDATE（卫语句以本事务可见性为准）。
        // P-514：tx 里用 FOR UPDATE 锁住了这行 users，事务开着期间不能再走第二条
        // 连接——祝贺信 INSERT 的 receiver_id 外键要向父行拿 KEY SHARE 锁，与之互等
        // （死锁检测看不见这环：本事务那头是客户端在等）。实测挂 899.9s。
        let mut tx = db.begin().await?;
        let credited = sqlx::query(
            r#"
            INSERT INTO spark_ledger (id, user_id, amount, kind,
                                     idempotency_key, balance_after)
            SELECT nextval('spark_ledger_id_seq'), $1, $2, 'class_promotion',
                   $3, u.spark_balance + $2
            FROM users u
            WHERE u.id = $1
              AND NOT EXISTS (SELECT 1 FROM spark_ledger
                              WHERE idempotency_key = $3)
            FOR UPDATE
            "#,
        )
        .bind(uid)
        .bind(reward)
        .bind(&idem)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if credited > 0 {
            if let Err(e) = sqlx::query(
                "UPDATE users SET spark_balance = spark_balance + $2                  WHERE id = $1",
            )
            .bind(uid)
            .bind(reward)
            .execute(&mut *tx)
            .await
            {
                tx.rollback().await?;
                tracing::error!(%e, uid, "promotion balance update failed");
                continue;
            }
            tx.commit().await?;
            // 通知放提交后：不占锁发信，失败也不回滚已到账的奖励（要出声，P-323）
            if let Err(e) = sqlx::query(
                "INSERT INTO messages (sender_id, receiver_id, subject, body) \
                 SELECT NULL, $1, $2, $3 WHERE u_notice_enabled($1, 'class_promo')",
            )
            .bind(uid)
            .bind("等级晋升祝贺")
            .bind(format!(
                "恭喜晋升至「{level_name}」！系统发放晋升奖励 {reward} 魔力，已入账。\
                 继续保持做种与分享，更高等级还有更多奖励。"
            ))
            .execute(db)
            .await
            {
                tracing::warn!(%e, uid, "晋升祝贺信写入失败（奖励已入账）");
            }
        } else {
            tx.rollback().await?;
        }
    }
    demote_with_notice(db).await?;
    Ok(())
}
