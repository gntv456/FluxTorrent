-- 0544 section_dict 名称定位索引（2026-12-04）
--
-- 旧三列维度双路筛选（legacy_filter_dual）的 sections 半边按
-- `sd.name = (SELECT name FROM media WHERE id = $n)` 定位字典项，
-- section_dict 此前只有主键（id），name 无索引 → 相关子查询对外层
-- 每行全表扫 304 行字典再乘 torrents 2.3 万行。pg_stat_statements 实测
-- 主列表/兼容/RSS 同族查询 0.6-24s/次、日均数万次（单条语句累计
-- 130h CPU）。加 (kind, name) 复合索引后子查询走索引定位。
--
-- 同时按 12-03 体检把线上已手动建的该索引收编进仓库（漂移即事故）。
CREATE INDEX IF NOT EXISTS idx_section_dict_kind_name
  ON section_dict (kind, name);
