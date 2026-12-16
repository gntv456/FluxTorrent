//! 对刷检测 ①：同 IP 双账号对刷（自 collusion.rs 拆出，300 行门禁）。
//! 入口仍是 `collusion::collusion_check`，这里只放 `self_deal_check`。

use sqlx::PgPool;

/// ① 同 IP 双账号对刷（30 分钟窗口聚合 announce_ips）。
/// NAT 误伤规避：只认「同 IP 同 swarm 且一方 seeding、另一方 leeching」
/// 的方向性对倒；双方都在下载（NAT 拼团）或都在做种（同盒子保种）不命中。
/// CGNAT 去噪（2026-11-16）：热门种上两个真人共用户口型 IP 一传一下
/// 是常态（线上 125/967 人被标 = 规则在这张网上失效）。真对刷是持续的
/// 流量搬移，必然跨多颗种同向共现；故要求同一账号对在窗内 ≥N 颗种
/// 都成立（site_settings: collusion_deal_min_swarms，出厂 3）才记。
///
/// 病态输入（2026-12-15 压测实测，70 万 peer / 同 IP 多用户形态）：本查询
/// 单条跑 **50 分钟**不结束，把 PG 打到 381%，且 `JOB_HARD_TIMEOUT_SECS`
/// 掐的只是 worker 侧的等待——PG 后端上那条 SELECT 继续跑，下一轮又起
/// 一条 ⇒ 3 条叠加。根因在查询形状里：
///   ① `per_group` 没有组大小上限。注释假设「每组通常 2~4 个账号」，但一个
///      NAT 出口（校园网/公司/做种盒）后面挂 30+ 个账号是真实形态；
///      `unnest × unnest × 2 个方向 × 2 次回表` 是组大小的平方。
///   ② 方向验证**回表 announce_ips**，而回表走 `idx_announce_ips_window
///      (seen_at, ip, info_hash)`——前导列是范围条件，每次定位都要扫过窗内
///      大量行；PG 对 CTE 的行数估算又偏低 200 倍（估 767 对、实 18 万对）
///      ⇒ 选了 Nested Loop ⇒ 18 万次高代价回表。
///   ③ 没有任何 PG 侧超时。
/// 修法（不动 schema）：`per_group` 一遍聚合顺手产出「做过种 / 下过载的账号
/// 数组」，**全程不回表**；组大小上限见 [`DEAL_MAX_GROUP_USERS`]；整条查询包在
/// 事务里设事务级 `statement_timeout`（`set_config(…, true)`，见
/// [`DEAL_QUERY_TIMEOUT_MS`]）——超时由 PG 自己取消，连接干净、不叠加。
///
/// 另一层：原查询在大组上**整组都是误报**。对照数据（30 账号 / 12 颗种上随机
/// 做种或下载）原查询报 227 对「对刷」；主站「125/967 人被标」是同一机制。
/// 裁掉大组既修性能也修误报，且不漏检——出口后面的真对刷账号在它们共现的
/// 其它种上仍会被小 group 捕获。
pub async fn self_deal_check(db: &PgPool) -> anyhow::Result<u64> {
    // 近 30 分钟内，同 IP 同 swarm 里「我下你种 + 你下我种」任一方向的账号对。
    // 去重键 = 无序账号对 + hash（a<b 规范化），防止一 swarm 多 peer 重复计数。
    // 六轮审计 P1-A：旧写法 `recent a JOIN recent b` 是 O(n²) 自连接——
    // 30 分钟窗口内同 (ip, hash) 的行数平方级膨胀（2 万活跃 peer 的站
    // ≈ 6.9 亿中间行，实测 56 行就产生 400 行过滤）。改为先按 (ip, hash)
    // 聚合成小数组再在数组内配对：每组通常只有 2~4 个账号，配对数是组内
    // 平方但组极小；聚合在索引扫描上下推，PG 只物化多账号组。
    let min_swarms: i64 = sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings \
         WHERE name = 'collusion_deal_min_swarms'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .unwrap_or(3)
    .clamp(1, 50);
    // 整条查询在一个事务里跑，只为设置事务级 `statement_timeout`：它是 PG 侧的
    // 硬保证（超时 = PG 自己取消查询，连接回到池里是干净的）；而 `with_lock`
    // 的 tokio 超时只掐 worker 侧的等待、PG 上那条 SELECT 照跑。只读事务。
    let mut tx = match db.begin().await {
        Ok(t) => t,
        Err(e) => return Err(e.into()),
    };
    // ⚠ 不能写 `SET LOCAL statement_timeout = $1`：PG 的 `SET` 语句不接受绑定
    // 参数（2026-12-16 在百灵实测：`syntax error at or near "$1"`，job 每轮必败，
    // 对刷检测等于停摆）。`set_config(name, value, is_local=true)` 语义相同
    // （事务级、COMMIT/ROLLBACK 即失效）且**可以**绑定参数。
    sqlx::query("SELECT set_config('statement_timeout', $1, true)")
        .bind(format!("{}ms", DEAL_QUERY_TIMEOUT_MS))
        .execute(&mut *tx)
        .await?;
    let rows: Vec<(i64, i64, String, String)> = match sqlx::query_as(DEAL_SQL)
        .bind(min_swarms)
        .bind(DEAL_MAX_GROUP_USERS as i64)
        .fetch_all(&mut *tx)
        .await
    {
        Ok(r) => r,
        Err(e) => {
            // 超时/出错：显式回滚，把「取消」记成一条可读的日志而不是让
            // 调度器当成「本轮 0 命中」静默吞掉。
            let _ = tx.rollback().await;
            tracing::warn!(
                error = %e,
                timeout_ms = DEAL_QUERY_TIMEOUT_MS,
                max_group_users = DEAL_MAX_GROUP_USERS,
                "self_deal 查询未完成（超时或出错），本轮放弃；\
                 下一 tick 重试"
            );
            return Ok(0);
        }
    };
    tx.commit().await?;
    let mut n = 0u64;
    for (ua, ub, hash, ip) in rows {
        let agent = format!("deal:{}", &hash[..8.min(hash.len())]);
        for uid in [ua, ub] {
            // peer_ip 存的是共享出口 IP（2026-11-16 修：旧写法把 info_hash
            // 绑进 peer_ip，证据列一直是哈希）；24h 去重闸同 audit_hold。
            let _ = sqlx::query(
                "INSERT INTO cheat_events (user_id, agent, peer_ip, reason) \
                 VALUES ($1, $2, $3, \
                 'self_deal（同 IP 双账号同 swarm 一传一下，疑似对刷）') \
                 ON CONFLICT (user_id, agent, reason) DO UPDATE \
                   SET hits = cheat_events.hits + 1, last_seen = now() \
                 WHERE cheat_events.last_seen < now() - interval '24 hours'",
            )
            .bind(uid)
            .bind(&agent)
            .bind(&ip)
            .execute(db)
            .await?;
        }
        n += 1;
    }
    Ok(n)
}

/// `per_group` 的组大小上限。一个 (ip, info_hash) 组里超过这个账号数的，不可能是
/// 「双账号对刷」的正常形态——那是一个 NAT 出口后面的真实人群（校园网/公司/
/// 做种盒）。裁掉它不损失检测能力：出口后面的真对刷账号在它们共现的**其它**
/// 种上仍会被别的组捕获。出厂 20：主站实测均值 6 账号/组，压测病态形态 33。
const DEAL_MAX_GROUP_USERS: usize = 20;

/// `self_deal` 查询的 PG 侧超时。主站同查询均值 830ms / 最大 3.7s；给到 30s
/// 是「正常永远碰不到、病态一定掐断」的位置。超时后 PG 取消查询、本轮放弃，
/// 下一轮重试——与叠加 50 分钟相比，放弃一轮的代价是 0。
/// 2026-12-16 在百灵实测过它真的起作用：19.6 万行 announce_ips 上查询在
/// 30.20s 被 PG 取消、job 正常收尾（`ok=true`）、不叠加。
const DEAL_QUERY_TIMEOUT_MS: u64 = 30_000;

/// 占位符：`$1` = 最少共现 swarm 数（min_swarms），`$2` = 组大小上限。
const DEAL_SQL: &str = r#"
    WITH per_group AS (
        -- 一遍聚合同时产出三样：账号清单（配对用）、做过种的账号、下过载的
        -- 账号（验方向用）。同一遍扫描顺带算出后两个 ⇒ **全程不回表**
        -- announce_ips：窗内行只读一次，`seen_at` 范围只扫一遍。
        SELECT ip, info_hash,
               array_agg(DISTINCT user_id)                         AS users,
               array_agg(DISTINCT user_id)
                   FILTER (WHERE seeding)                          AS seeders,
               array_agg(DISTINCT user_id)
                   FILTER (WHERE leeching)                         AS leechers
        FROM announce_ips
        WHERE seen_at > now() - interval '30 minutes'
        GROUP BY ip, info_hash
        HAVING count(DISTINCT user_id) BETWEEN 2 AND $2
           -- 方向性预筛：组内既出现过做种又出现过下载才可能配对
           AND bool_or(seeding) AND bool_or(leeching)
    ),
    -- 同组配对 + 验方向一步完成：一传一下任一方向成立即算这颗种「同向」。
    -- `NOT MATERIALIZED`：默认 CTE 会物化落盘（实测 directed 1 万行就写
    -- 临时文件再读回）；这里只被引用两次、且很小，内联更快。
    directed AS NOT MATERIALIZED (
        SELECT g.ip, g.info_hash,
               LEAST(s1.user_id, s2.user_id)    AS ua,
               GREATEST(s1.user_id, s2.user_id) AS ub
        FROM per_group g
        CROSS JOIN LATERAL unnest(g.users) AS s1(user_id)
        CROSS JOIN LATERAL unnest(g.users) AS s2(user_id)
        WHERE s1.user_id < s2.user_id
          AND ((s1.user_id = ANY(g.seeders)
                AND s2.user_id = ANY(g.leechers))
            OR (s2.user_id = ANY(g.seeders)
                AND s1.user_id = ANY(g.leechers)))
    ),
    -- 同一账号对在窗内 ≥N 颗种**同向**共现才算数（见函数头 CGNAT 去噪）
    persistent AS (
        SELECT ua, ub FROM directed
        GROUP BY ua, ub
        HAVING count(DISTINCT info_hash) >= $1
    )
    SELECT DISTINCT d.ua, d.ub, d.info_hash, d.ip
    FROM directed d
    JOIN persistent p ON p.ua = d.ua AND p.ub = d.ub
    "#;
