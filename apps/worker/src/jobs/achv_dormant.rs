//! 成就发放/休眠标记。
//! 从 jobs.rs 按域拆出。
//!
//! 指标口径（0507 运营体检三批参数化）：四族指标此前在本文三处
//! 硬编码同一份 SQL——加一个新成就类型要同步改三处，且与
//! me_achievements 的 CASE、arcade_stubs 的 metric_of 共四处漂移
//! 风险。现改为读 achievement_metrics 注册表（0507，0507 迁移播种
//! 全部既有指标）动态拼聚合 CTE：新增指标 = INSERT 一行注册表，
//! 零代码改动。gacha_draws/stub_count 两例派生类特判保留在代码内
//! （前者查独立表，后者依赖同轮授予结果）。

use sqlx::PgPool;

/// 读注册表：返回 `(metrics CTE 体, 指标名序列)`。每行拼
/// `({expr}) AS {metric}`，expr 里 {u} 占位替换为 users 别名 u。
/// 名字直接从注册表行带出（旧版从拼好的 CTE 字符串 split(" AS ")
/// 反解析——指标表达式自带 AS/别名时中段被切飞，UNION 里拼出
/// `'name,\n (expr)::bigint)'` 这种字符串字面量与括号残肢，运行期
/// syntax error，成就引擎因此从未跑通过一轮）。注册表为空时回退
/// 空串（调用方 SQL 里保留 seeding_bytes 最小集，成就引擎静默空转）。
/// 0551：spark_ledger 类指标（append-only，游戏计数族）改读
/// user_metric_counters 计数器表——表达式里 `count(*) … kind='game'
/// AND ref_type='x'` 的计数语义由「kind=game 且 ref_type 前缀=指标名」
/// 等价物化为计数器行，注册表原 expr 保留做口径对照不再执行。
pub(super) async fn metrics_cte(
    db: &PgPool,
) -> anyhow::Result<(String, Vec<String>)> {
    let counters_ready = sqlx::query_scalar::<_, bool>(
        "SELECT to_regclass('user_metric_counters') IS NOT NULL",
    )
    .fetch_one(db)
    .await
    .unwrap_or(false);
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT metric, sql_expr FROM achievement_metrics ORDER BY position",
    )
    .fetch_all(db)
    .await?;
    let names: Vec<String> = rows.iter().map(|(m, _)| m.clone()).collect();
    let cols = rows
        .iter()
        .map(|(m, expr)| {
            // 0551：spark_ledger 类指标读计数器（指标名即计数器 metric 键），
            // COALESCE 兜底未回填用户；其余指标维持注册表 expr 实算
            // （rescue/upload/post/subtitle 是可变集，seeding_bytes 是列）。
            // 0551 表未建（迁移未应用）时回落注册表 expr 实算——宁可慢
            // 一轮，不让成就链在升级窗口报错（advance 侧已同步短路）。
            if counters_ready && expr.contains("spark_ledger") {
                format!(
                    ",\n                   (COALESCE((SELECT c.val \
                     FROM user_metric_counters c \
                     WHERE c.user_id = u.id
                     AND c.metric = '{}'), 0)::bigint) AS {}",
                    m, m
                )
            } else {
                format!(
                    ",\n                   ({}::bigint) AS {}",
                    expr.replace("{u}", "u"),
                    m
                )
            }
        })
        .collect();
    Ok((cols, names))
}

/// 0551 增量推进：spark_ledger (watermark, now] 段按 (user_id, 指标)
/// GROUP BY 合并入计数器，watermark 单调推进。append-only 保证计数
/// 只增不减，与「注册表 expr 全量 count」语义等价（历史口径对齐由
/// 首建基线完成——计数器缺行时 COALESCE 0，基线回填在首推进里覆盖）。
async fn advance_metric_counters(db: &PgPool) -> anyhow::Result<()> {
    // 0551 未应用（表不存在）时静默跳过——worker 不跑迁移，升级窗口内
    // worker 可能先于 api 的新迁移就绪（compose 依赖序之外的手动场景）；
    // 计数器缺位时 metrics_cte 的 COALESCE 子查询会炸整条成就链，
    // 这里提前短路保住「成就静默空转一轮」而非整批报错。
    let ready = sqlx::query_scalar::<_, bool>(
        "SELECT to_regclass('user_metric_counters') IS NOT NULL",
    )
    .fetch_one(db)
    .await
    .unwrap_or(false);
    if !ready {
        return Ok(());
    }
    // 注册表里 spark_ledger 类指标名单（计数器键）
    let metrics: Vec<(String,)> = sqlx::query_as(
        "SELECT metric FROM achievement_metrics \
         WHERE sql_expr LIKE '%spark_ledger%'",
    )
    .fetch_all(db)
    .await?;
    if metrics.is_empty() {
        return Ok(());
    }
    let wm: i64 = sqlx::query_scalar(
        "SELECT COALESCE((SELECT value::bigint FROM site_settings \
         WHERE name = 'achv_metric_watermark'), 0)",
    )
    .fetch_one(db)
    .await?;
    // 指标 → (kind, ref_type 前缀匹配) 的物化规则（与注册表 expr 同源：
    // game_plays 只按 kind 不分 ref；其余按 ref_type = 指标派生词）。
    // 映射受控复制自 achievement_metrics 播种行（0551 注释同步纪律）。
    let mut tx = db.begin().await?;
    // 增量段: (wm, now]，cap 一次最多 20 万行（落后太多分轮追，避免单轮长事务）
    let up_to: (i64,) = sqlx::query_as(
        "SELECT COALESCE(max(id), 0)::bigint FROM spark_ledger WHERE id > $1",
    )
    .bind(wm)
    .fetch_one(&mut *tx)
    .await?;
    let max_id = up_to.0;
    if max_id <= wm {
        tx.rollback().await?;
        return Ok(());
    }
    let capped = wm + 200_000;
    let eff_max = capped.min(max_id);
    // 逐指标 UPSERT：增量段内 (kind, ref_type, amount<0) 过滤 + GROUP BY user
    // ⚠️ amount < 0 是语义关键（复查 2026-12-05 补）：注册表 10 个 spark 类
    // expr 全部带 `l.amount < 0`——只数「游玩支出」不数「赢局奖励」
    // （earn_spark_tx "game" 奖励路径现网 2015 行占 30%，漏掉会计数虚高、
    // 成就提前误发）。
    for (m,) in &metrics {
        let (kind, ref_type): (&str, Option<&str>) = derive_kind_ref(m);
        let n = sqlx::query(
            r#"
            INSERT INTO user_metric_counters (user_id, metric, val, updated_at)
            SELECT d.user_id, $1, d.c, now()
            FROM (
                SELECT l.user_id, count(*) AS c
                FROM spark_ledger l
                WHERE l.id > $2 AND l.id <= $3
                  AND l.kind = $4
                  AND l.amount < 0
                  AND ($5::text IS NULL OR l.ref_type = $5)
                GROUP BY l.user_id
            ) d
            ON CONFLICT (user_id, metric) DO UPDATE
              SET val = user_metric_counters.val + EXCLUDED.val,
                  updated_at = now()
            "#,
        )
        .bind(m)
        .bind(wm)
        .bind(eff_max)
        .bind(kind)
        .bind(ref_type)
        .execute(&mut *tx)
        .await?;
        if n.rows_affected() > 0 {
            tracing::debug!(
                metric = %m,
                n = n.rows_affected(),
                "metric counters advanced"
            );
        }
    }
    sqlx::query(
        "UPDATE site_settings SET value = $1::text \
         WHERE name = 'achv_metric_watermark'",
    )
    .bind(eff_max)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 指标名 → (kind, ref_type) 物化映射。受控复制自 achievement_metrics
/// 播种 expr（0551）：game_plays 无 ref 过滤，其余指标名去掉 `_plays`
/// 等后缀即 ref_type；新增 spark 类指标须同步本函数。
fn derive_kind_ref(metric: &str) -> (&'static str, Option<&'static str>) {
    match metric {
        "game_plays" => ("game", None),
        "scratch_plays" => ("game", Some("scratch")),
        "jgg_plays" => ("game", Some("jgg")),
        "bs_plays" => ("game", Some("bigsmall")),
        "farm_water" => ("game", Some("farm_water")),
        "farm_plant" => ("game", Some("farm_plant")),
        "capsule_plays" => ("game", Some("capsule")),
        "wheel_plays" => ("game", Some("wheel")),
        "fishing_plays" => ("game", Some("fishing")),
        "pet_feeds" => ("game", Some("pet_feed")),
        _ => ("game", None),
    }
}

/// 成就授予（0079 G6，U3D 口径教育站收敛版）：注册表指标聚合 → 达标授予 + 火花奖励。
/// 幂等：PK (user_id, def_id) 天然防重；奖励走幂等键 achievement:{def_code}:{uid}。
/// 0551：先增量推进 spark_ledger 类计数器（append-only 物化），metrics CTE
/// 的 10 个游戏计数指标随之降为计数器行读——全站扫描从「15 子查询 ×
/// 全用户 × 全史分区」降为「5 实算 + 10 计数器读」，单轮 8.8s → 亚秒级。
pub(crate) async fn achievement_grant(db: &PgPool) -> anyhow::Result<u64> {
    advance_metric_counters(db).await?;
    let (metric_cols, metric_names) = metrics_cte(db).await?;
    let unions = unions_sql(&metric_names);
    // 「达标行」生成器：metrics 宽表 → m 纵表 (user_id, metric, val) → 与 defs 比对。
    // 三条查询共用同一结构——旧版第二条/第三条把宽表内联后直接引用 m.metric/m.val
    // （宽表没有这两列），写成那天起就是坏的；旧版第一条 INSERT 因 split 损坏
    // 先炸，永远轮不到它们，本次修复第一条后才暴露（live_db_tests 实测复现）。
    let due_sql = |select: &str, tail: &str| {
        format!(
            r#"
        WITH metrics AS (
            SELECT u.id AS user_id{metric_cols}
            FROM users u WHERE u.status < 2
        ),
        m AS (
            {unions}
        ),
        due AS (
            SELECT m.user_id, d.id AS def_id, d.code, d.reward_sparks, m.val
            FROM m JOIN achievement_defs d
              ON d.metric = m.metric AND m.val >= d.threshold
        )
        {select}
        FROM due d{tail}
        "#
        )
    };
    // 授予：注册表指标逐行比对 def.metric/threshold
    let insert_sql = due_sql(
        "INSERT INTO user_achievements (user_id, def_id, metric_value)
        SELECT user_id, def_id, val",
        "
        ON CONFLICT (user_id, def_id) DO NOTHING",
    );
    let _res = sqlx::query(&insert_sql).fetch_all(db).await?;
    // RETURNING 只能引用目标表列（code/reward_sparks 属于 achievement_defs）。
    // 改为插入后反查达标行。
    let res: Vec<(i64, i64, String, i64, i64)> = sqlx::query_as(&due_sql(
        "SELECT d.user_id, d.def_id, d.code, d.reward_sparks, d.val",
        "",
    ))
    .fetch_all(db)
    .await?;
    for &(uid, def_id, ref code, reward, _val) in &res {
        if reward > 0 {
            let idem = format!("achievement:{code}:{uid}");
            // 审计修复（原子性）：INSERT 流水与 UPDATE 余额包进同一事务——
            // 两语句分离时中途崩溃会出现「流水已落、余额未加」（或反之），对账永久撕裂。
            // 幂等护栏只在 INSERT 上判断：事务内已插入的行对本事务可见，
            // UPDATE 再带同款 NOT EXISTS 会恒 0 行 → 整体回滚 → 奖励静默
            // 丢失（链路缺陷 #10 同款）。INSERT 未插入 = 已发过，跳过余额。
            let mut tx = db.begin().await?;
            let inserted = sqlx::query(
                r#"
                INSERT INTO spark_ledger
                    (id, user_id, amount, kind, idempotency_key, balance_after)
                SELECT nextval('spark_ledger_id_seq'), $1, $2,
                       'achievement', $3,
                  u.spark_balance + $2 FROM users u WHERE u.id = $1
                AND NOT EXISTS (SELECT 1 FROM spark_ledger
                  WHERE idempotency_key = $3)
                "#,
            )
            .bind(uid)
            .bind(reward)
            .bind(&idem)
            .execute(&mut *tx)
            .await?
            .rows_affected()
                > 0;
            if inserted {
                sqlx::query(
                    "UPDATE users SET spark_balance = spark_balance + $2 \
                     WHERE id = $1",
                )
                .bind(uid)
                .bind(reward)
                .execute(&mut *tx)
                .await?;
            }
            tx.commit().await?;
        }
        let _ = def_id;
    }
    if !res.is_empty() {
        tracing::info!(n = res.len(), "achievements grant pass done");
    }
    // 新授予（本轮才落 user_achievements 的行）发站内信；历史达标行只走上面的
    // 幂等发奖路径，不重复发信。实现与事故背景见 achv_pm.rs（dev.9 修复）。
    super::achv_pm::grant_pms(db, &metric_cols, &unions).await?;
    Ok(res.len() as u64)
}

/// m CTE 的 UNION ALL 体：注册表每指标一行 (user_id, metric, val)。
pub(super) fn unions_sql(metric_names: &[String]) -> String {
    metric_names
        .iter()
        .enumerate()
        .map(|(i, m)| {
            let head = if i == 0 {
                "SELECT user_id, "
            } else {
                "UNION ALL SELECT user_id, "
            };
            format!("{head}'{m}' AS metric, {m} AS val FROM metrics")
        })
        .collect::<Vec<_>>()
        .join("\n            ")
}

#[cfg(test)]
mod tests;
