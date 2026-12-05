-- 0546 announce_seen 日分区改造（2026-12-04 性能巡检 P1-5；2026-12-05 复查重排）
--
-- 背景（生产实测 2026-12-04）：
--   announce_seen 是全站最大表（1.26GB / 931 万行，pkey 482MB）。
--   写入 = 每 announce 事件一行（峰值 ~9.8 万行/小时），清理 = 每轮消费循环
--   DELETE seen_at < now()-'3 days'（announce_main.rs）。自 11-28 上线以来
--   累计 DELETE 7600 万行，autovacuum 已跑 415 次仍在追——死元组反复膨胀、
--   pkey 索引持续虚胖，是「服务器性能要求低」目标下最大的单点浪费。
--
-- 方案：RANGE (seen_at) 日分区 + DROP PARTITION 替代 DELETE。
--   * 日粒度：3 天保留窗意味着每日 DROP 一块 ~7GB+索引 的死数据，瞬间完成
--     且不产生死元组（对照月分区仍要 DELETE 边界日）。
--   * 维护复用既有 ensure_partitions / drop_expired_partitions 骨架：新增
--     日分区预建（[今日, +1 日]）与 announce_seen_ 前缀的过期处置
--     （worker 侧随本批代码改动，见 maintain.rs）。
--
-- ⚠️ 唯一约束代价（已权衡）：分区表主键必须含分区键 → pkey 变为
--   (event_id, seen_at)。event_id 是 Redis 流 id（全局唯一），跨日重投
--   理论上不可能；ON CONFLICT (event_id) 会因无唯一索引报错 → 写入点
--   同步改为 ON CONFLICT (event_id, seen_at)（process_event.rs；xreport 用
--   自己的 xreport_seen 表不动）。语义不变：重复事件仍被 DO NOTHING 吞掉。
--
-- ⚠️ 执行顺序（2026-12-05 复查修正，原版在有数据的库上必炸）：
--   原版「建父表 → INSERT 存量 → 建默认分区」——分区父表在没有任何分区时
--   插入数据行直接报 `no partition of relation found for row`。原版只在
--   空表上验证过（INSERT 无行不触发找分区），属假绿。现改为分区先于 INSERT。
--   索引也在数据搬完后再建：空表上建瞬时完成，931 万行上建要对 1.26GB 排序。
--
-- ⚠️ 保留窗内的数据必须直接落日分区（2026-12-05 复查第二处必炸点）：
--   若全部落默认分区，worker 的 ensure_daily_partitions 建今日分区时，
--   PG 要确认新分区范围内默认分区无行，否则报
--   `updated partition constraint for default partition would be violated`。
--   所以迁移按 worker 同口径预建 [今日-3, 今日+1] 五个日分区（退役判定
--   upper < today-4，这五天不会被退役），窗外历史才落默认分区，由 worker
--   在保留窗过后整体 DETACH+DROP。分区边界/命名与 maintain.rs 同源。
--
-- ⚠️ 迁移窗口：单事务内全量搬 931 万行约 1-2 分钟，期间对旧表的 ACCESS
--   EXCLUSIVE 由 RENAME 起持有到提交；announce 消费有 Redis 流+PEL 缓冲，
--   tracker/前端不受影响。
--   ⚠️ 本迁移**不可重入**（RENAME 之后重跑会找不到 announce_seen）：
--   sqlx 单事务执行，失败整体回滚，不会留下半成品。

-- ① 改名让位（旧表与索引随名走；改名是元数据操作，瞬间完成）
ALTER TABLE announce_seen RENAME TO announce_seen_legacy;

-- ② 新分区父表（主键/索引见 ⑤：数据搬完再建）
CREATE TABLE announce_seen (
    event_id text NOT NULL,
    user_id  bigint NOT NULL,
    seen_at  timestamptz NOT NULL DEFAULT now()
) PARTITION BY RANGE (seen_at);

-- ③ 保留窗内的日分区（与 worker ensure_daily_partitions 同口径）+ 默认分区。
--    二者都必须先于 INSERT 存在（见头注）。
DO $$
DECLARE
    d date;
BEGIN
    -- i = -1 → today+1；i = 3 → today-3（整数 FOR 步长恒 +1，别写递减区间）
    FOR i IN -1 .. 3 LOOP
        d := current_date - i;
        EXECUTE format(
            'CREATE TABLE announce_seen_%s PARTITION OF announce_seen '
            || 'FOR VALUES FROM (%L) TO (%L)',
            to_char(d, 'YYYYMMDD'), d::text, (d + 1)::text);
    END LOOP;
END $$;
CREATE TABLE announce_seen_default PARTITION OF announce_seen DEFAULT;

-- ④ 迁移存量（全量保留；按 seen_at 路由到日分区或默认分区）
INSERT INTO announce_seen (event_id, user_id, seen_at)
SELECT event_id, user_id, seen_at FROM announce_seen_legacy;

-- ⑤ 约束与索引在数据落位后建（主键须含分区键；pkey 覆盖 event_id 前缀
--    查询，seen_at 供裁剪/审计）。父表上建会级联到全部分区。
ALTER TABLE announce_seen ADD PRIMARY KEY (event_id, seen_at);
CREATE INDEX IF NOT EXISTS idx_announce_seen_seen_at ON announce_seen (seen_at);

-- ⑥ legacy 表 DROP（数据已全部搬入新表；不保留：每日备份里有）
DROP TABLE announce_seen_legacy;

-- ⑦ 台账：表已分区标记（供 ops 面板/巡检查询；settings_meta 不登记——
--   该键只读不进后台面板，无写权需求，避免 0039 缺省 min_class=99 坑）
INSERT INTO site_settings (name, value) VALUES ('announce_seen_partitioned', 'yes')
ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value;
