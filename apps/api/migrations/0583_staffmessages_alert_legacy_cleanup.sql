-- 0583: staffmessages 告警旧口径清理（2026-12-27）
--
-- 前提：0582 已上线，且所有 API/worker 实例都已改读 alert_state（告警状态）。
-- 本迁移做三件事（全部幂等）：
--   1. 退役 0577 的旧告警索引 idx_staffmessages_alert_category —— 它的
--      answered 维度已不再服务告警查询，0582 的 idx_staffmessages_alert_state
--      已替代；
--   2. 清零告警行上遗留的 answered / ticket_status 历史值（0582 为可回滚
--      保留了旧值；旧列从此只属于用户来信 permission IS NULL）；
--   3. 加 CHECK 约束钉死两个域：
--        用户来信 (permission IS NULL)：alert_state = 0；
--        系统告警 (permission IS NOT NULL)：answered = 0 且 ticket_status = 0。
--
-- 上线顺序：先完成 0582 对应代码的全量升级，确认无旧二进制实例，再应用
-- 0583（旧二进制会向告警行写 answered/ticket_status，违反新 CHECK 约束）。
-- 回滚注意：0583 后不应直接回滚到 0582 之前的二进制；本迁移已清零告警行
-- 旧状态列，告警归档状态以 alert_state 为准。

DROP INDEX IF EXISTS idx_staffmessages_alert_category;

UPDATE staffmessages
   SET answered = 0,
       ticket_status = 0
 WHERE permission IS NOT NULL
   AND (answered <> 0 OR ticket_status <> 0);

ALTER TABLE staffmessages
    DROP CONSTRAINT IF EXISTS staffmessages_state_split_check;
ALTER TABLE staffmessages
    ADD CONSTRAINT staffmessages_state_split_check
    CHECK (
        (permission IS NULL AND alert_state = 0)
        OR (permission IS NOT NULL AND answered = 0 AND ticket_status = 0)
    );
