-- 0545 cheat_events 自动解决部分索引（2026-12-04）
--
-- 反作弊自动解决 UPDATE（resolved_at IS NULL AND false_positive IS NOT TRUE
-- AND last_seen < 窗口）走全表扫 4.5 万行，pg_stat_statements 实测
-- 4.1s×213 + 3.5s×2059（挂在每小时 tick 族，12-04 日志体检）。
-- 部分索引直击该谓词（线上双站已 CONCURRENTLY 预建，本迁移收编防漂移）。
CREATE INDEX IF NOT EXISTS idx_cheat_events_autoresolve
  ON cheat_events (last_seen)
  WHERE (resolved_at IS NULL AND false_positive IS NOT TRUE);
