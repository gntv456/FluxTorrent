//! 做种激励。
//! 从 jobs.rs 按域拆出。

use sqlx::PgPool;

/// 做种收益小时结算（0074 改造：稀有度衰减 + 时长饱和，NP/U3D 口径融合）。
/// 每用户每小时一条流水，幂等键 = seeding:{user}:{yyyymmddhh}。
///
/// 做种收益结算（每小时一次，全站批量）。
///
/// 公式（**公式本体在 DB 函数里**，见迁移 0133，worker/API 共用同一真相源）：
///   每颗种子 s_i = ( 种子档位分 + 个人做种时长档位分 )
///                × min(1, log10(1+size_GB)/log10(1+vol_base))   -- 体积对数饱和
///                × (1 + rarity_k × seeders^-rarity_exp)         -- 稀有度加成
///                × scale                                        -- 总标定
///   时魔 = ( base + floor( (2/π)·cap·atan(Σ × curve_k) ) ) × (donor ? donor_mult : 1)
///        × (1 + class_rate(class_id))                    -- 0525 等级加成
///   单种积分额外乘：bonus_factor（盒子）× official_mult（0488 官种）
///                × (1 + area_rate 官区)（0525）× publisher_mult（0425）
///
/// 档位分：
///   种子维度（第一命中优先）—— 濒危 2.0（seeders≤1 且 完成≥3）/ 高龄 1.5（>365天）/ 老种 1.0（>180天）
///                            / 大体积 0.75（≥100GiB）/ 中体积 0.5（≥25GiB）/ 日常 0.25
///   个人做种时长 —— ≥1年 +2.0 / 6-12月 +1.0 / 3-6月 +0.75 / 1-3月 +0.5 / 不足1月 0
///
/// 改造要点（2026-09-19，对照 NP/Gazelle/U3D 后）：① 补体积因子堵「堆小种」套利
/// （旧公式 1000 颗 1MB 能拿 ~205/h，比保 6 颗濒危大种还高）；② 个人做种时长从
/// 「衰减乘数」改为「加分档位」（三家都奖励长期保种，我们此前方向相反）；
/// ③ 稀有度从「只惩罚热门」改为「加成独苗」（seeders 大时仍趋近 1）。
/// 参数全部走 site_settings（`seeding_*`），标签/曲线可热调。标定见迁移注释。
///
/// 反假保种（0071）：回连不可达且从无上传的做种行不计。
/// 反假保种（0071）：回连不可达且从无上传的做种行不计。
/// 数据新鲜度：`last_seen_at` 超过僵尸阈值（max(2h, 2×announce_interval)）的行不计 ——
/// 客户端崩溃/卸载不会发 stopped 事件，`sweep_stale_peers` 虽会清理标记，但那是另一个 tick
/// 的任务；结算不该依赖"另一个 job 恰好跑过"，所以这里独立过滤一次（同一阈值函数）。
pub async fn seeding_reward(
    db: &PgPool,
    stale_secs: i64,
) -> anyhow::Result<u64> {
    let hour = chrono::Utc::now().format("%Y%m%d%H").to_string();
    let res = sqlx::query(
        r#"
        INSERT INTO spark_ledger (id, user_id, amount, kind, idempotency_key, balance_after)
        SELECT nextval('spark_ledger_id_seq'), d.id, d.amount, 'seeding_reward', d.idem, u.spark_balance + d.amount
        FROM (
            -- MATERIALIZED：参数行必须只求值一次。若不显式物化，优化器可能把
            -- seeding_params() 内联进 nestloop 内层 → 每颗种子读 8 次 site_settings。
            -- 0488 官种倍率：与 API 预估同源调用 seeding_official_mult()，
            -- 物化一次（STABLE 函数内联进 nestloop 会逐颗种子读 settings）。
            WITH p AS MATERIALIZED (
                SELECT *, seeding_official_mult() AS official_mult,
                       -- 0525 官区加成：官方种单种积分额外 +(rate)，
                       -- 与 API 预估同源（STABLE 函数物化一次）。
                       seeding_area_official_rate() AS area_rate
                FROM seeding_params()
            ),
            per_torrent AS (
                -- donor_privileged（0295）：真捐赠永久，或 vip_until / donor_until
                -- 任一未过期。此前这里直接读 u.donor，而魔力购买 VIP 会顺带把
                -- donor 置 TRUE 且全库无复位路径 ⇒ 30 天待遇变永久。
                -- P0-2（2026-10-07 保种组审计）：幽灵做种过滤从「connectable=0 且
                -- uploaded=0」升级为三条件——port=0（未开监听，纯 curl 伪造）或
                -- 回连不可达的行一律不计收益。实测旧口径下 port=0 的裸 HTTP
                -- GET 即可令 seeding=true 领收益，且 uploaded>0/connectable 历史值
                -- 都能绕过旧过滤。
                -- cheat 拉黑（P1 累进处置）：存在任一未处置的 ghost/speed/reset
                -- 类作弊事件的用户整体停发（管理组处置后自动恢复）。
                SELECT u.id AS user_id, donor_privileged(u.id) AS donor,
                       u.class_id,
                       seeding_torrent_bonus(
                           t.size,
                           t.seeders,
                           (EXTRACT(EPOCH FROM (now() - t.created_at)) / 86400.0)::double precision,
                           t.times_completed,
                           (GREATEST(s.seeded_seconds, 0) / 3600.0)::double precision,
                           p.vol_base, p.rarity_k, p.rarity_exp, p.scale
                       ) * COALESCE(sb.bonus_factor, 1.0)
                       -- 0488 官种倍率：单种加成乘数（1.0=关闭），仍进
                       -- Σ → arctan 封顶；不叠加独立 A 值，避免击穿标定。
                       * (CASE WHEN t.official_tag
                               THEN p.official_mult ELSE 1.0 END)
                       -- 0525 官区加成：官种单种积分 ×(1+rate)，第二层
                       -- 口径（区域维度），与 0488 倍率（数值维度）并存。
                       * (1.0 + CASE WHEN t.official_tag
                                     THEN p.area_rate ELSE 0.0 END)
                       -- 0425 发布者三档衰减（同类站对标 A-）：自发种按种龄
                       -- 乘 publisher 乘数；非发布者恒 1.0（函数内判）。
                       * seeding_publisher_mult(
                             t.owner_id = u.id,
                             (EXTRACT(EPOCH FROM (now() - t.created_at)) / 86400.0)::double precision)
                       AS b
                FROM users u
                JOIN snatches s ON s.user_id = u.id AND s.seeding
                -- 0380 盒子倍率：经人工审核的盒子用户保种额外加成。
                -- LEFT JOIN + COALESCE(...,1.0)——没登记盒子的人就是 1.0，
                -- 绝不能让「没这条记录」变成 0 收益（那是全站性事故）。
                LEFT JOIN seedbox_effective sb ON sb.user_id = u.id
                JOIN torrents t ON t.id = s.torrent_id
                  AND s.last_port > 0
                  -- 口径（0310）：只有 0(DEAD，实锤不可信) 阻断；
                  -- -2(SUSPECT，无法验证，如仅加密连接客户端)与 -1(未测)
                  -- 同等放行——通用站不可误伤加密客户端用户。
                  --
                  -- A 修复（2026-11-17）：旧写法 NOT COALESCE(connectable=0,false)
                  -- 对 connectable=0 一刀切排除且不读 connectable_gate，与
                  -- seeding_gate::verdict（默认 off 不否决在种）口径打架。实测全站
                  -- 8.1 万条 connectable=0 做种被挡，其中 5.4 万条 uploaded>0（真做种
                  -- 者，含单体上传 605GB 却被探测误判不可达），约 900 用户做种奖励为 0。
                  -- 新口径：有真实上传一定放行；connectable=0 且 uploaded=0 的真幽灵
                  -- 仅当站点显式 connectable_gate=hard 时才挡（默认 off 放行）。
                  AND (
                      s.connectable IS DISTINCT FROM 0
                      OR s.uploaded > 0
                      OR COALESCE(
                          (SELECT value FROM site_settings WHERE name = 'connectable_gate'),
                          'off'
                      ) <> 'hard'
                  )
                CROSS JOIN p
                WHERE u.status < 2
                  -- 0369 M3：作弊停权期间同挂起口径停发做种收益（到期由
                  -- cheat_enforce 清扫 cheat_banned_until 后自动恢复）。
                  -- 2026-11-15 站长拍板：未处置探测事件（ghost/speed/reset）
                  -- **不再停发收益**——原 NOT EXISTS 闸因 false_positive 全
                  -- NULL 从未生效过，修复后实测会拦 60 人（reset 41/speed
                  -- 18/ghost 7），其中计数器回退/盒子超速/冷种探测的合法
                  -- 解释占多数（实测假阳率 94% 级）。探测信号只产出证据与
                  -- 案件，经济处罚权收归案件停权处置（cheat_banned_until）。
                  AND NOT COALESCE(u.cheat_banned_until > now(), false)
                  AND s.last_seen_at > now() - ($2::bigint * interval '1 second')
                ),
            per_user AS (
                SELECT user_id, donor, class_id, sum(b) AS bonus_raw
                FROM per_torrent GROUP BY user_id, donor, class_id
            ),
            medal_mult AS (
                -- 0540 勋章加成接线（2026-12-01 站长拍板 A）：佩戴中的勋章
                -- bonus_addition_factor 求和为收益率（每枚 +N%），上线 clamp
                -- +50% 防叠爆。口径与商店展示一致（medal-hall 排序同源）；
                -- 未过期（expires_at NULL=永久）；过期勋章不参与。零佩戴
                -- = 1.0（COALESCE），绝不因「没戴」变 0 收益。
                SELECT um.user_id,
                       1.0 + LEAST(COALESCE(sum(m.bonus_addition_factor), 0.0),
                                   0.50) AS mult
                FROM user_medals um
                JOIN medals m ON m.id = um.medal_id
                WHERE um.wearing
                  AND (um.expires_at IS NULL OR um.expires_at > now())
                GROUP BY um.user_id
            )
            SELECT pu.user_id AS id,
                   -- 0525 等级加成：class 越高收益越厚（+0..22% / 贵宾10%），
                   -- 与 API 预估同源调用 seeding_class_rate()。
                   -- 0540 勋章加成：×(1+Σ佩戴加成)，clamp +50%，与 API 预估
                   -- 同源（seeding_est 同一聚合）。
                   (seeding_hourly(pu.bonus_raw, p.base, p.cap, p.curve_k,
                                   p.donor_mult, pu.donor)::double precision
                    * (1.0 + seeding_class_rate(pu.class_id))
                    * COALESCE(mm.mult, 1.0))::bigint AS amount,
                   'seeding:' || pu.user_id || ':' || $1 AS idem
            FROM per_user pu CROSS JOIN p
            LEFT JOIN medal_mult mm ON mm.user_id = pu.user_id
        ) d JOIN users u ON u.id = d.id
        WHERE NOT EXISTS (
            SELECT 1 FROM spark_ledger l WHERE l.idempotency_key = d.idem
        )
        "#,
    )
    .bind(&hour)
    .bind(stale_secs)
    .execute(db)
    .await?;
    // 0354 harem 邀请分润：紧随主结算的独立语句（同小时参数、独立 kind
    // 'seeding_referral'，实现与钳制口径单测在 seeding_referral.rs）。
    // 余额重算段（下方「近 2 小时有流水」）以 kind 无关的窗口取数，
    // 新 kind 的行天然被覆盖，无需放宽条件。
    super::seeding_referral::seeding_referral(db, &hour).await?;
    // 0072：顺手物化做种体积（ptppUserInfo 的 seedingSize 字段来源；earners 已扫全量做种行）
    sqlx::query(
        "UPDATE users u SET seeding_size = COALESCE(s.sz, 0) \
         FROM (SELECT s2.user_id, sum(t2.size) AS sz FROM snatches s2 \
               JOIN torrents t2 ON t2.id = s2.torrent_id WHERE s2.seeding GROUP BY s2.user_id) s \
         WHERE u.id = s.user_id",
    )
    .execute(db)
    .await?;
    // 刷新余额快照（权威在流水，快照仅展示）。
    // 行锁串行化：与 API 的「锁行读余额→插流水→改余额」事务互斥，避免聚合快照
    // 覆写并发事务刚落账的余额（丢失更新）；单事务内先锁后算，聚合与更新一致。
    // 审计修复（P0 锁表）：旧版 `WHERE id IN (SELECT id FROM users FOR UPDATE)` 每小时
    // 对全表行加锁，与所有写余额的 API 事务互斥（用户量大时持锁秒级）。改为只重算
    // 本小时流水覆盖到的用户 —— sum(ledger) 结果与其余用户现有快照一致，语义不变。
    // 深测四轮（2026-10-03）：排除 kind='orphan_offset' 系统对冲行——0266 迁移把
    // 历史孤儿流水对冲 -52374 挂在 root 名下（对账口径是全站合计，个人重算不该吃），
    // 否则首个重算周期就把 root 快照打成大负数（实测 -51619，游戏/签到跟着报负）。
    // 0428 之后 spark_balance 有 >=0 的 CHECK：历史 baseline 漂移的用户
    // （旧探针/手工改余额）算出来是负数时，旧 UPDATE 会整批抛错，所有人的
    // 做种收益一起停。负算行跳过并告警，先保住其余用户的发放。
    let neg: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM users u \
         LEFT JOIN balance_baseline b ON b.user_id = u.id \
         LEFT JOIN (SELECT user_id, sum(amount) AS s FROM spark_ledger \
                    WHERE kind <> 'orphan_offset' GROUP BY user_id) l \
           ON l.user_id = u.id \
         WHERE u.id IN (SELECT DISTINCT user_id FROM spark_ledger \
                        WHERE created_at > now() - interval '2 hours') \
           AND COALESCE(b.base_spark,0) + COALESCE(l.s,0) < 0",
    )
    .fetch_one(db)
    .await
    .unwrap_or(0);
    if neg > 0 {
        tracing::warn!(
            neg,
            "seeding_reward: negative snapshots skipped (baseline drift)"
        );
    }
    sqlx::query(
        "UPDATE users SET spark_balance = COALESCE(( \
             SELECT base_spark FROM balance_baseline \
             WHERE user_id = users.id), 0) \
           + COALESCE(( \
             SELECT sum(amount) FROM spark_ledger \
             WHERE user_id = users.id \
               AND kind <> 'orphan_offset'), 0) \
         WHERE id IN (SELECT DISTINCT user_id FROM spark_ledger WHERE created_at > now() - interval '2 hours') \
           AND COALESCE((SELECT base_spark FROM balance_baseline \
                         WHERE user_id = users.id), 0) \
             + COALESCE((SELECT sum(amount) FROM spark_ledger \
                         WHERE user_id = users.id \
                           AND kind <> 'orphan_offset'), 0) >= 0",
    )
    .execute(db)
    .await?;
    Ok(res.rows_affected())
}
