//! 促销到期/魔力池/保种退出结算。
//! 从 jobs.rs 按域拆出。

use chrono::Datelike;
use sqlx::PgPool;

/// 促销到期回收（M06：到期自动回收，无残留）。
/// 审计修复：保留历史窗口——hr_enforce 建 H&R 快照时要按 completed_at 时点
/// 回查「当时是否处于免费窗口」豁免，物理删掉近期促销会让回查失明（误判违规）。
/// 计费查询全部走 `starts_at <= now() < ends_at` 生效窗口，不受历史保留影响。
/// 口径对齐（P2）：边界日含当日删除（`<=`），与 API 侧
/// apps/api/src/staff_http/stats.rs do_cleanup 完全一致。
/// 窗口定尺（2026-12-04 生产实测）：回查最深的消费方是 H&R 的
/// `hr_scan_lookback_hours`（site_settings，代码 clamp 1..720h=30 天，线上 6h）；
/// billing 按事件时点回查但 announce 积压重放远短于此。365 天保留曾让
/// 主站 promotions 堆到 16 万行（5.7 万过期滞留），promo 合成子查询
/// 被 Bitmap Scan 拖慢 → 列表页慢查询 2 小时 600+ 条（最高 11.6s）。
/// 35 天 = 30 天回查上限 + 5 天余量，两消费方都在界内。
pub async fn expire_promotions(db: &PgPool) -> anyhow::Result<u64> {
    let res = sqlx::query(
        "DELETE FROM promotions WHERE ends_at <= now() - interval '35 days'",
    )
    .execute(db)
    .await?;
    refresh_promo_columns(db).await;
    Ok(res.rows_affected())
}

/// 0548 物化列回填钩子（2026-12-04 性能巡检 P2-11）：
/// torrents.promo_kind/promo_until ← promotions 全局+单种合成档。
/// 60s 一轮（本函数挂在 expire_promotions 所在的 60s 主循环），任何促销
/// 写入点（preserve 续期/promo_set/interact/发种自动促销…12 处）都不必
/// 各自回填——本轮统一追平，读侧容忍 ≤60s 陈旧。
/// 列未建（0548 未应用）时静默跳过。幂等：IS DISTINCT FROM 守门，
/// 无变化时 0 行 UPDATE。
async fn refresh_promo_columns(db: &PgPool) {
    // 列存在性探针一次；失败＝列还没建（迁移未应用）
    let ready = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM information_schema.columns \
         WHERE table_name='torrents' AND column_name='promo_kind')",
    )
    .fetch_one(db)
    .await
    .unwrap_or(false);
    if !ready {
        return;
    }
    let r = sqlx::query(
        r#"
        WITH x AS (
            SELECT t.id,
                   max(CASE p.kind::text WHEN 'x2' THEN 2 WHEN 'x2free' THEN 2
                                         WHEN 'x2half' THEN 2 ELSE 1 END) AS mu,
                   min(CASE p.kind::text WHEN 'free' THEN 0 WHEN 'x2free' THEN 0
                                         WHEN 'half' THEN 5 WHEN 'x2half' THEN 5
                                         WHEN 'p30' THEN 3 ELSE 10 END) AS du,
                   min(p.ends_at) AS ends_at
            FROM torrents t
            JOIN promotions p ON p.starts_at <= now() AND p.ends_at > now()
                 AND (p.torrent_id = t.id OR (p.torrent_id IS NULL AND (
                      p.scope = 'global'
                      OR (p.scope = 'official' AND t.official_tag)
                      OR (p.scope = 'non_official' AND NOT t.official_tag)
                      OR (p.scope = 'category'
                          AND t.category_id = p.category_id))))
            GROUP BY t.id
        )
        UPDATE torrents t SET
            promo_kind = CASE WHEN x.mu > 1 OR x.du < 10 THEN
                CASE WHEN x.du = 0 AND x.mu = 2 THEN 'x2free'
                     WHEN x.du = 0 THEN 'free'
                     WHEN x.du = 5 AND x.mu = 2 THEN 'x2half'
                     WHEN x.du = 5 THEN 'half'
                     WHEN x.du = 3 THEN 'p30'
                     WHEN x.mu = 2 THEN 'x2' END
                ELSE NULL END,
            promo_until =
                CASE WHEN x.mu > 1 OR x.du < 10 THEN x.ends_at ELSE NULL END
        FROM x
        WHERE t.id = x.id
          AND (t.promo_kind, t.promo_until) IS DISTINCT FROM
              (CASE WHEN x.mu > 1 OR x.du < 10 THEN
                CASE WHEN x.du = 0 AND x.mu = 2 THEN 'x2free'
                     WHEN x.du = 0 THEN 'free'
                     WHEN x.du = 5 AND x.mu = 2 THEN 'x2half'
                     WHEN x.du = 5 THEN 'half'
                     WHEN x.du = 3 THEN 'p30'
                     WHEN x.mu = 2 THEN 'x2' END
                ELSE NULL END,
               CASE WHEN x.mu > 1 OR x.du < 10 THEN x.ends_at ELSE NULL END)
        "#,
    )
    .execute(db)
    .await;
    match r {
        Ok(res) if res.rows_affected() > 0 => {
            tracing::debug!(n = res.rows_affected(), "promo 物化列回填");
        }
        Ok(_) => {}
        Err(e) => {
            tracing::info!(error = %e, "promo 物化列回填失败（下轮重试）")
        }
    }
    // 清档：促销已全部过期的行（不在 x 里但物化值还挂着）
    let _ = sqlx::query(
        "UPDATE torrents SET promo_kind = NULL, promo_until = NULL \
         WHERE (promo_kind IS NOT NULL OR promo_until IS NOT NULL) \
           AND NOT EXISTS (SELECT 1 FROM promotions p \
                WHERE p.starts_at <= now() AND p.ends_at > now() \
                  AND (p.torrent_id = torrents.id
                       OR (p.torrent_id IS NULL AND (\
                       p.scope = 'global' \
                       OR (p.scope = 'official' AND torrents.official_tag) \
                       OR (p.scope = 'non_official'
                           AND NOT torrents.official_tag) \
                       OR (p.scope = 'category'
                           AND torrents.category_id = p.category_id)))))",
    )
    .execute(db)
    .await;
}

/// 魔法池双免联动（原实现为死功能：promo_started 全库无写入点）。
/// 站点时区 UTC+8 每月 1-3 号检查上月是否达标（donated_total >= goal），
/// 达标则开全站 scope 双免促销（x2free），幂等靠 promo_started 标记。
/// 0525（对照 StageAbove「戏台」口径）：促销窗从「检测日起滚动 3 天」
/// 改为「当月 1 日 00:00 起 3 天」固定窗口——检测窗本就在 1-3 号，
/// 无论哪天检测到，点亮的都是同一个「当月 1-3 日」窗，运营节奏可预期
/// （i18n magicPool.rule 文案「下月 1–3 号自动开启」即此语义）。
/// $1 是站点 +8h 伪 UTC 墙钟，date_trunc('month', $1) 即当月 1 号 00:00
/// 墙钟；识别侧（promo.rs/billing）只比较时间窗，无需感知偏移。
pub async fn magic_pool_promo(db: &PgPool) -> anyhow::Result<u64> {
    let now_site = chrono::Utc::now() + chrono::Duration::hours(8);
    if !(1..=3).contains(&now_site.day()) {
        return Ok(0);
    }
    let res = sqlx::query(
        r#"
        WITH prev AS (
            SELECT to_char(date_trunc('month', $1::date)
                   - interval '1 month', 'YYYY-MM') AS month
        ),
        pool AS (
            SELECT mp.month, mp.promo_started
            FROM magic_pool mp, prev
            WHERE mp.month = prev.month
              AND mp.donated_total >= mp.goal
              AND NOT mp.promo_started
        ),
        started AS (
            UPDATE magic_pool mp SET promo_started = TRUE
            FROM pool WHERE mp.month = pool.month
            RETURNING mp.month
        )
        INSERT INTO promotions
            (scope, torrent_id, kind, starts_at, ends_at, source)
        SELECT 'global', NULL, 'x2free',
               date_trunc('month', $1),
               date_trunc('month', $1) + interval '3 days', 'magic_pool'
        FROM started
        ON CONFLICT DO NOTHING
        "#,
    )
    .bind(now_site)
    .execute(db)
    .await?;
    let n = res.rows_affected();
    if n > 0 {
        tracing::info!(
            n,
            "magic_pool promo started (x2free, month 1-3 window)"
        );
    }
    Ok(n)
}

/// 全站促销开播播报（run.rs:164 的 job:announce_site_promos）。
///
/// 语义：检测「已生效但尚未播报过」的全站（scope=global）促销，向聊天室
/// （shoutbox）发一条系统播报——免费/双倍活动对散客的触达短板就在
/// 「开了没人知道」（产品分析 P0：促销触达）。幂等锚 promotions.id：
/// 播报过的促销在备注里带 id，重跑不重发（shoutbox 无删除通道，
/// 防刷屏是硬约束）。60s 一轮与调度注册的 cadence 一致。
/// 播报身份取在场最高等级职员（缺省 id=1）；无新促销时零查询副作用。
///
/// E-2 补齐（0423② 半成品）：promotions.announced_at 列自 0423 加上后
/// 零消费——「全员站内信」只在迁移注释里存在。现在 global 促销在
/// shoutbox 播报的同时给活跃用户（90 天内登录）发一封站内信，
/// 幂等改锚 announced_at（UPDATE ... WHERE announced_at IS NULL），
/// 与 shoutbox 的 LIKE 判据双保险。单种/分类促销仍不进全员信箱
/// （防刷屏），触达走种子页促销标记与愿望单推送等既有通道。
pub async fn announce_site_promos(db: &PgPool) -> anyhow::Result<u64> {
    // ① 站内信（announced_at 幂等；一次一条促销一条信，收件=活跃用户集）
    let pm = sqlx::query(
        r#"
        WITH fresh AS (
            SELECT id, kind, ends_at FROM promotions
            -- 0503 播报扩面：official/non_official/category 同为站点级运营动作，
            -- 对齐 10-26 设计口径（此前只播 global，其余三类静默上线）
            WHERE scope IN ('global', 'official', 'non_official', 'category')
              AND starts_at <= now() AND ends_at > now()
              AND announced_at IS NULL
            ORDER BY id LIMIT 1
        ),
        claimed AS (
            UPDATE promotions SET announced_at = now()
            WHERE id IN (SELECT id FROM fresh)
              -- 与头注「UPDATE ... WHERE announced_at IS NULL」对齐：
              -- 缺这句多副本会各发一轮全员信（第二个 UPDATE 不跳行）。
              AND announced_at IS NULL
            RETURNING id, kind, ends_at
        ),
        staff AS (
            SELECT id FROM users WHERE status < 2 AND class_id >= 99
            ORDER BY id LIMIT 1
        )
        INSERT INTO messages (sender_id, receiver_id, subject, body, kind)
        SELECT staff.id, u.id,
               CASE claimed.kind
                   WHEN 'x2free' THEN '促销开启：全站免费 + 双倍上传'
                   WHEN 'free'   THEN '促销开启：全站免费'
                   WHEN 'half'   THEN '促销开启：全站半量下载'
                   WHEN 'x2'     THEN '促销开启：全站双倍上传'
                   WHEN 'x2half' THEN '促销开启：全站双倍上传 + 半量下载'
                   ELSE '促销开启：全站促销活动'
               END,
               '促销已开启，截止 ' 
               || to_char(claimed.ends_at AT TIME ZONE 'Asia/Shanghai',
                                               'MM-DD HH24:mi') || '，抓紧时间下载！',
               'system'
        FROM claimed
        CROSS JOIN users u
        -- staff 为空时也要发：LEFT JOIN 让 sender_id 落 NULL（系统信），
        -- 否则 staff.id 不在 FROM 里＝运行期 missing FROM-clause，整条 job 失败。
        LEFT JOIN staff ON TRUE
        WHERE u.status < 2
          AND u.last_seen_at > now() - interval '90 days'
          -- 与欢迎信/违规信同口径：系统通知必须过收件人偏好闸
          AND u_notice_enabled(u.id, 'system')
          AND NOT EXISTS (SELECT 1 FROM users WHERE id = u.id AND id = staff.id)
        "#,
    )
    .execute(db)
    .await?;
    let pm_n = pm.rows_affected();
    if pm_n > 0 {
        tracing::info!(pm_n, "site promo announced via site mail");
    }
    // ② shoutbox 播报（原有通道，LIKE 判据保留）
    let res = sqlx::query(
        r#"
        WITH fresh AS (
            SELECT id, kind, ends_at FROM promotions
            WHERE scope = 'global' AND starts_at <= now() AND ends_at > now()
              AND NOT EXISTS (
                  SELECT 1 FROM shoutbox sb
                  WHERE sb.message LIKE '%promo:' || promotions.id || '%'
              )
            ORDER BY id LIMIT 3
        ),
        staff AS (
            SELECT id FROM users WHERE status < 2 AND class_id >= 99
            ORDER BY id LIMIT 1
        )
        INSERT INTO shoutbox (user_id, message)
        SELECT staff.id,
               CASE fresh.kind
                   WHEN 'x2free' THEN '🎉 全站 FREE + 双倍上传已开启！'
                   WHEN 'free'   THEN '🎉 全站 FREE 已开启！'
                   WHEN 'half'   THEN '🎉 全站 50% 下载已开启！'
                   WHEN 'x2'     THEN '🎉 全站双倍上传已开启！'
                   WHEN 'x2half' THEN '🎉 全站 2x上传+50%下载已开启！'
                   ELSE '🎉 全站促销活动进行中！'
               END
               || ' 截止 ' 
               || to_char(fresh.ends_at AT TIME ZONE 'Asia/Shanghai', 
                          'MM-DD HH24:mi')
               || '（promo:' || fresh.id || '）'
        FROM fresh CROSS JOIN staff
        "#,
    )
    .execute(db)
    .await?;
    let n = res.rows_affected();
    if n > 0 {
        tracing::info!(n, "site promo announced to shoutbox");
    }
    Ok(n)
}
