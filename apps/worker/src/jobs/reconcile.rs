//! 对账差异告警与快照对账。
//! 从 jobs.rs 按域拆出。

use sqlx::PgPool;

/// 对账告警（每 6h，先于 reconcile_snapshots 执行）：比对「流水聚合 vs 快照」，
/// 差异超阈值即 error 告警。reconcile 负责静默收敛快照漂移；本 job 负责「收敛前
/// 先留证」——付费下载不扣快照、捐赠套餐漏落流水这类「快照与流水背离」的缺陷，
/// 正是靠静默 reconcile 掩盖的（有流水注入路径绕过快照 = 真实账目差异）。
/// 注意：演示数据（0018）自带无流水的初始余额/流量，会稳定触发本告警。
/// 旧注释说「执行 0108 清理后消失」——**现网实测不成立**：0108 之后仍有 141 个
/// 「余额不为零却一条流水都没有」的账户（2026-10-19 复核）。真正让告警静默的动作
/// 是把这些种子余额登记进 `balance_baseline.base_spark`（与流量侧 `base_up/base_down`
/// 同一套机制），那是改账目的数据迁移，归站方定尺；本 job 现在负责把两类漂移
/// 分开报数，值班一眼能看出该找谁。
pub async fn reconcile_diff_alert(db: &PgPool) -> anyhow::Result<()> {
    // P-419：聚合口径必须与 `seeding.rs` 的余额重算**同一条尺**：
    //   权威余额 = balance_baseline.base_spark
    //              + sum(spark_ledger.amount 排除 kind='orphan_offset')
    // 旧公式只比 `sum(spark_ledger)` vs `sum(spark_balance)`，两处漏项：
    //   ① 没加 base_spark —— 而 maintain.rs 每月把旧分区流水**冻结进基线**
    //      （归档后主表里就没有那些行了），于是每一次冻结都让告警按冻结额
    //      永久误报；
    //   ② 没排除 orphan_offset —— 0266 挂在 root 名下的 -52374 对冲行是
    //      全站口径的系统行，个人重算不吃它（seeding.rs 注释写得很清楚），
    //      聚合比对照吃 ⇒ 平白多算 52374。
    // 现网实测（2026-10-19）：旧式 diff=-2465156，其中 52374 是 ②，
    // 余下 -2412782 全部来自 141 个「余额不为零却一条流水都没有」的演示/种子
    // 账户（0018 灌的初始余额从没进基线也没补流水）⇒ 属真实差异信号，
    // 但清账动作（把这些余额登记进 base_spark）是数据迁移，归站方定尺。
    let (ledger_spark, snapshot_spark): (i64, i64) = sqlx::query_as(
        "SELECT \
           COALESCE((SELECT sum(amount) FROM spark_ledger \
                       WHERE kind <> 'orphan_offset'), 0)::bigint \
           + COALESCE((SELECT sum(base_spark) FROM balance_baseline), \
               0)::bigint, \
           COALESCE((SELECT sum(spark_balance) FROM users), 0)::bigint",
    )
    .fetch_one(db)
    .await?;
    let spark_diff = ledger_spark - snapshot_spark;
    // 阈值 ±1000：并发窗口内的正常漂移容忍；持续超限 = 存在绕过流水的动账路径
    if spark_diff.abs() > 1000 {
        // 归因：把「谁在漂」分成两类写进日志——有流水仍漂＝真嫌疑（动账绕过了
        // 流水），无流水却有余额＝演示/种子未入基线（数据卫生）。值班读的是一句
        // 能动手的话，而不是一个要自己反查的全站差额。
        let (drift_live, drift_seed): (i64, i64) = sqlx::query_as(
            "SELECT count(*) FILTER (WHERE EXISTS \
               (SELECT 1 FROM spark_ledger l WHERE l.user_id = u.id \
                 AND l.kind <> 'orphan_offset')), \
             count(*) FILTER (WHERE NOT EXISTS \
               (SELECT 1 FROM spark_ledger l WHERE l.user_id = u.id)) \
             FROM users u WHERE u.spark_balance <> COALESCE((SELECT base_spark \
               FROM balance_baseline b WHERE b.user_id = u.id), 0) \
               + COALESCE((SELECT sum(l.amount) FROM spark_ledger l \
                 WHERE l.user_id = u.id AND l.kind <> 'orphan_offset'), 0)",
        )
        .fetch_one(db)
        .await?;
        tracing::error!(
            ledger = ledger_spark,
            snapshot = snapshot_spark,
            diff = spark_diff,
            drift_with_ledger = drift_live,
            drift_zero_ledger = drift_seed,
            "对账告警：spark 总差额（ledger-snapshot）超阈值。diff 是全站汇总差——
             drift_with_ledger=0 时没有任何账户真漂移，差额通常来自无基线行的
             账户（未播种 balance_baseline，0520 起注册口已补）或快照时差；
             drift_with_ledger>0 才是账户级真漂移＝疑似绕过流水的动账源"
        );
    }
    let (ledger_up, snapshot_up, ledger_down, snapshot_down): (
        i64,
        i64,
        i64,
        i64,
    ) = sqlx::query_as(
        "SELECT \
           COALESCE((SELECT sum(delta_up) FROM traffic_ledger), 0)::bigint \
           + COALESCE((SELECT sum(base_up) FROM balance_baseline), \
               0)::bigint, \
           COALESCE((SELECT sum(uploaded) FROM users), 0)::bigint, \
           COALESCE((SELECT sum(delta_down) FROM traffic_ledger), 0)::bigint \
           + COALESCE((SELECT sum(base_down) FROM balance_baseline), \
               0)::bigint, \
           COALESCE((SELECT sum(downloaded) FROM users), 0)::bigint",
    )
    .fetch_one(db)
    .await?;
    // 阈值（0311 site_settings 化，anticheat_reconcile_tolerance_gb，缺省 10GiB）
    let tolerance: i64 = sqlx::query_scalar::<_, String>(
        "SELECT value FROM site_settings \
         WHERE name = 'anticheat_reconcile_tolerance_gb'",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .unwrap_or(10)
    .clamp(1, 1024)
        * 1024
        * 1024
        * 1024;
    // 列名只能来自下面这份字面量数组：SQL 里的标识符不能当参数绑定，
    // 数组之外没有别的取值来源。
    for (name, snap, base, delta, ledger_v, snapshot_v) in [
        (
            "uploaded",
            "uploaded",
            "base_up",
            "delta_up",
            ledger_up,
            snapshot_up,
        ),
        (
            "downloaded",
            "downloaded",
            "base_down",
            "delta_down",
            ledger_down,
            snapshot_down,
        ),
    ] {
        let diff = ledger_v - snapshot_v;
        if diff.abs() <= tolerance {
            continue;
        }
        // 归因（与 spark 侧 P-419 同一套两分法）：有流水仍漂＝真嫌疑；无流水却
        // 有快照＝演示/种子未登记进 base_*（数据卫生）。现网实测（2026-10-19）：
        // 25,165,824,000 B 的全站差额 100% 出自 4 个「一条流量流水都没有」的
        // 种子账户 ⇒ 旧文案「存在流水外的流量变动源」把数据卫生误报成缺陷，
        // 值班照它去查动账路径就是白跑一趟。
        let (drift_live, drift_seed): (i64, i64) = sqlx::query_as(&format!(
            "SELECT count(*) FILTER (WHERE EXISTS \
                   (SELECT 1 FROM traffic_ledger l WHERE l.user_id = u.id)), \
                 count(*) FILTER (WHERE NOT EXISTS \
                   (SELECT 1 FROM traffic_ledger l WHERE l.user_id = u.id)) \
                 FROM users u WHERE u.{snap} <> COALESCE((SELECT b.{base} \
                   FROM balance_baseline b WHERE b.user_id = u.id), 0) \
                   + COALESCE((SELECT sum(l.{delta}) FROM traffic_ledger l \
                     WHERE l.user_id = u.id), 0)"
        ))
        .fetch_one(db)
        .await?;
        tracing::error!(
            field = name,
            ledger = ledger_v,
            snapshot = snapshot_v,
            diff = diff,
            drift_with_ledger = drift_live,
            drift_zero_ledger = drift_seed,
            "对账告警：流量快照与「基线+流水」合计背离超阈值（drift_with_ledger \
             个账户有流水仍漂＝疑似绕过流水的流量变动源，drift_zero_ledger 个\
             账户的快照没有任何流量流水＝演示/种子未登记进 balance_baseline.\
             base_up/base_down，属数据卫生）"
        );
    }
    let negatives: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM users WHERE spark_balance < 0 OR \
         uploaded < 0 OR downloaded < 0",
    )
    .fetch_one(db)
    .await?;
    if negatives > 0 {
        tracing::error!(
            count = negatives,
            "对账告警：{} 个用户快照为负值（超花/负流量，请核查动账路径）",
            negatives
        );
    }
    Ok(())
}

/// P0-1 兜底纠偏：全量重算 users/torrents 快照（每 6h 一次）。
/// 快照权威在流水；增量化后的点刷可能因历史漂移累积误差，低频全量对账收敛。
pub async fn reconcile_snapshots(db: &PgPool) -> anyhow::Result<()> {
    sqlx::query(
        "UPDATE users SET \
         uploaded = COALESCE((SELECT base_up FROM balance_baseline \
             WHERE user_id = users.id), 0) \
           + COALESCE((SELECT sum(delta_up) FROM traffic_ledger \
             WHERE user_id = users.id), 0), \
         downloaded = COALESCE((SELECT base_down FROM balance_baseline \
             WHERE user_id = users.id), 0) \
           + COALESCE((SELECT sum(delta_down) FROM traffic_ledger \
             WHERE user_id = users.id), 0)",
    )
    .execute(db)
    .await?;
    // 2026-11-06：点刷统一走 peer_counts（分批 + 归零写回 + raw string）。
    // 旧写法全表 23,751 个种子逐个 count，实测 221 秒 ⇒ 6 小时一次的对账
    // 任务把 worker 堵死近 4 分钟；同批补「归零写回」（对账是全量权威
    // 口径，计数该落 0 却留着旧值就是漂移本身）。坑位说明见 peer_counts.rs。
    super::peer_counts::refresh_all_peer_counts(db).await?;
    Ok(())
}

/// 抽卡两本账（券 / 碎片）的快照收敛。
///
/// 与流量的 [`reconcile_snapshots`] 同一纪律（2026-12-01 双向审计 P2-8）：
/// **权威在流水，快照只是读侧缓存**。此前抽卡没有任何对账任务，直连改库、
/// 事务外的补偿脚本、异常中断留下的漂移会永久留在快照里——而 `/gacha/me`
/// 与后台统计都读快照，玩家看到的就是错数。
///
/// 先告警后收敛：告警里带「漂移用户数 + 净差」，收敛会抹掉证据，所以必须
/// 先留痕（同 reconcile_diff_alert 与 reconcile_snapshots 的先后关系）。
/// 缺失行按流水净额补建（与 `shards::ensure_shard_row` 同口径）：只在流水里
/// 有券的会员不该因为没快照行就被当成 0。
pub async fn reconcile_gacha(db: &PgPool) -> anyhow::Result<()> {
    // 净额为负的账户（有支出、无对应发放流水）不能参与归位：快照表有
    // CHECK(balance >= 0)，一条负账就让整批 UPDATE 撞约束回滚，整个对账
    // 等于没跑（本地实测：root 一句 -211 直接把任务打死）。这类账户本身
    // 就是「绕过流水的动账」证据，只报不动，交人工核查。
    let (t_neg, s_neg): (i64, i64) = sqlx::query_as(
        "SELECT \
         (SELECT count(*) FROM (SELECT user_id FROM gacha_ticket_ledger \
            GROUP BY user_id HAVING sum(delta) < 0) t), \
         (SELECT count(*) FROM (SELECT user_id FROM gacha_shard_ledger \
            GROUP BY user_id HAVING sum(delta) < 0) s)",
    )
    .fetch_one(db)
    .await?;
    if t_neg > 0 || s_neg > 0 {
        tracing::error!(
            ticket_users = t_neg,
            shard_users = s_neg,
            "抽卡账本净额为负：快照保持不动，需人工核查（对账只收敛\
             净额 >= 0 的账户；负账=有支出却没有对应发放流水）"
        );
    }
    let (t_users, s_users): (i64, i64) = sqlx::query_as(
        "SELECT \
         (SELECT count(*) FROM gacha_ticket_balance b \
           WHERE b.balance <> COALESCE((SELECT sum(delta) FROM \
             gacha_ticket_ledger l WHERE l.user_id = b.user_id), 0) \
             AND COALESCE((SELECT sum(delta) FROM gacha_ticket_ledger l \
               WHERE l.user_id = b.user_id), 0) >= 0), \
         (SELECT count(*) FROM gacha_shard_balance b \
           WHERE b.balance <> COALESCE((SELECT sum(delta) FROM \
             gacha_shard_ledger l WHERE l.user_id = b.user_id), 0) \
             AND COALESCE((SELECT sum(delta) FROM gacha_shard_ledger l \
               WHERE l.user_id = b.user_id), 0) >= 0)",
    )
    .fetch_one(db)
    .await?;
    if t_users > 0 || s_users > 0 {
        tracing::warn!(
            ticket_drift_users = t_users,
            shard_drift_users = s_users,
            "抽卡快照漂移：按流水净额收敛（权威在流水；站方直改库的余额\
             会被归位到流水口径）"
        );
    }
    // 补缺失行（只补净额 > 0 的：既避免给全站灌空行，也躲开负额）
    sqlx::query(
        "INSERT INTO gacha_ticket_balance (user_id, balance) \
         SELECT user_id, sum(delta)::int FROM gacha_ticket_ledger \
         GROUP BY user_id HAVING sum(delta) > 0 \
         ON CONFLICT (user_id) DO NOTHING",
    )
    .execute(db)
    .await?;
    sqlx::query(
        "INSERT INTO gacha_shard_balance (user_id, balance) \
         SELECT user_id, sum(delta)::int FROM gacha_shard_ledger \
         GROUP BY user_id HAVING sum(delta) > 0 \
         ON CONFLICT (user_id) DO NOTHING",
    )
    .execute(db)
    .await?;
    // 归位（净额为零也写回 0：留着旧值就是漂移本身）
    sqlx::query(
        "UPDATE gacha_ticket_balance b SET balance = COALESCE(( \
           SELECT sum(delta)::int FROM gacha_ticket_ledger l \
           WHERE l.user_id = b.user_id), 0) \
         WHERE b.balance IS DISTINCT FROM COALESCE(( \
           SELECT sum(delta)::int FROM gacha_ticket_ledger l \
           WHERE l.user_id = b.user_id), 0) \
           AND COALESCE((SELECT sum(delta)::int FROM gacha_ticket_ledger l \
             WHERE l.user_id = b.user_id), 0) >= 0",
    )
    .execute(db)
    .await?;
    sqlx::query(
        "UPDATE gacha_shard_balance b SET balance = COALESCE(( \
           SELECT sum(delta)::int FROM gacha_shard_ledger l \
           WHERE l.user_id = b.user_id), 0) \
         WHERE b.balance IS DISTINCT FROM COALESCE(( \
           SELECT sum(delta)::int FROM gacha_shard_ledger l \
           WHERE l.user_id = b.user_id), 0) \
           AND COALESCE((SELECT sum(delta)::int FROM gacha_shard_ledger l \
             WHERE l.user_id = b.user_id), 0) >= 0",
    )
    .execute(db)
    .await?;
    Ok(())
}
