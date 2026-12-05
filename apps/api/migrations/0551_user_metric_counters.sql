-- 0551 成就指标计数器基线（2026-12-05 二阶段性能批 S1）
--
-- 背景（生产实测）：achievement_grant 每小时 3 次全站扫描——15 个指标 ×
-- 全量用户（4687 人）在一条 metrics CTE 里重算，其中 10 个 spark_ledger
-- 游戏计数指标全是相关子查询（Append 扫全部月分区），单次 8.8s /
-- 75 万块读，三段查询（INSERT+反查+PM）各跑一遍 ≈ 每小时 26s PG 专烧。
--
-- 方案：user_metric_counters 计数器表（user_id × metric 每人一行）。
--   * 本迁移只建表；基线回填与增量推进在 worker achievement_grant 内
--     事务化完成（0551 只做结构，避免迁移里跑 30s+ 的回填阻塞部署）。
--   * 语义约定：counter 表**只服务 spark_ledger 类（append-only）指标**——
--     注册表 sql_expr 含 'spark_ledger' 的行走计数器；其余 5 指标
--     （seeding_bytes 是列、rescue/upload/post/subtitle 是可变集——
--     status/deleted 会回退）维持每轮实算，保证口径不漂。
--   * ⚠️ 过滤纪律（复查 2026-12-05 补）：注册表 10 个 spark 类 expr
--     全部带 `l.amount < 0`（只数游玩支出，不数赢局奖励）——worker
--     增量 SQL 必须带同款过滤，漏掉会把 earn 类正数行计入 plays。
--   * 增量推进：记 watermark = 上次处理到的 max(spark_ledger.id)，每轮
--     只扫 (watermark, now] 增量段 GROUP BY user_id, kind 合并入计数器，
--     watermark 单调推进。扫描代价从「全史 × 全用户」降为「增量段 ×
--     命中用户」。
--   * 回填：**不在迁移里做**（避免长事务）。水位线初值 0，由 worker 首次
--     运行起每轮推进 ≤20 万行（advance_metric_counters 的 cap），主站
--     ~200 万行约 10 轮（10 小时）追平。追平期间计数器是**部分值**——只会
--     延迟授予、不会误发（阈值判断偏低安全），勿当作 bug。

CREATE TABLE IF NOT EXISTS user_metric_counters (
    user_id  bigint NOT NULL,
    metric   text   NOT NULL,
    val      bigint NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, metric)
);

COMMENT ON TABLE user_metric_counters IS
  '成就指标计数器（0551）：spark_ledger 类 append-only 指标的物化计数，worker 增量推进；其余指标每轮实算';

-- watermark 存 site_settings（进程无关，多副本共享推进基点）
INSERT INTO site_settings (name, value) VALUES ('achv_metric_watermark', '0')
ON CONFLICT (name) DO NOTHING;
