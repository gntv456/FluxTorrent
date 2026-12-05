-- 0549 低价值索引清理 + runtime_logs 查询索引（2026-12-04 性能巡检 P2-12）
--
-- 盘点口径（生产 pg_stat_user_indexes，主站 30 天窗口）：
-- 扫描次数 < 100 且体积 > 1MB 的非约束索引。判定纪律：
--   * 有**等值/分组查询方**的保留（哪怕现在扫得少——面板是低频口）；
--   * 纯冗余重复（同列集另一个索引已覆盖）或 0 扫描且无查询方的删。
--
-- ① idx_torrents_sd_trgm（12MB）：idx_torrents_small_descr_trgm（15MB）
--    同列同算子类（gin small_descr gin_trgm_ops），0019 与 0470 双建——
--    0470 是重复件，删。
-- ② idx_torrents_raw_ih（5MB）：raw_info_hash v1 兼容列，唯一约束已由
--    torrents_raw_ih 相关约束承担？否——该索引非唯一。raw_info_hash 的
--    查询点只有 announce 兜底（process_event COALESCE 路径），保留但降级
--    观察。本迁移不删（保守纪律）。
-- ③ shoutbox_created（5.4MB）：shoutbox 列表 ORDER BY id DESC 走 pkey，
--    created 列零查询方，删。
-- ④ runtime_logs 两索引改造：
--    - runtime_logs_instance_ts_idx (instance, ts DESC) 47MB 零扫描——
--      面板实例下拉按 ts 窗聚合（7d 全扫）用不上它；等值 instance 筛选
--      是列表次要参数。删旧建单列 instance（重复值少、体积小一个量级）。
--    - runtime_logs_level_ts_idx (level, ts DESC) 36MB/15 次扫描——
--      面板列表 level = $1 等值 + ORDER BY id DESC 实际走不到（排序键
--      是 id 不是 ts）。改单列 level。
--    - 面板 ORDER BY id DESC 无索引支撑（id pkey 有，pkey 即可），不动。

-- ① 冗重复件（0019/0470 双建，保留 0019 原件）
DROP INDEX IF EXISTS idx_torrents_sd_trgm;

-- ③ shoutbox_created 零查询方
DROP INDEX IF EXISTS shoutbox_created;

-- ④ runtime_logs 两索引瘦身
DROP INDEX IF EXISTS runtime_logs_instance_ts_idx;
DROP INDEX IF EXISTS runtime_logs_level_ts_idx;
CREATE INDEX IF NOT EXISTS runtime_logs_instance_idx ON runtime_logs (instance);
CREATE INDEX IF NOT EXISTS runtime_logs_level_idx ON runtime_logs (level);
