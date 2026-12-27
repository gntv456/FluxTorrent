-- 0582: staffmessages.alert_state —— 系统告警独立状态（IA v2.1 下一步，2026-12-27）
--
-- 背景：告警此前借用 answered 表达归档（0=待处理，1=已归档），而 answered
-- 同时是用户来信工单状态（ticket_status>=2）的物化投影。两套语义共用一列，
-- 每个写口都必须记得 permission 守卫；0582 把告警状态拆到独立列：
--   · 用户来信（permission IS NULL）：只用 answered / ticket_status；
--   · 系统告警（permission IS NOT NULL）：只用 alert_state（ticket_status /
--     answered 在告警行上的旧值仅作历史遗留，不再读写）。
--
-- 取值：0=待处理，1=已归档。回填从告警行旧 answered 取：
--   permission IS NOT NULL AND answered=1 → alert_state=1；其余默认 0。
-- 不重写旧 answered / ticket_status 字节（回滚旧二进制仍可读旧口径）。
--
-- 应用层只允许 repo/staff_ticket.rs::archive_alerts_many 写 alert_state
-- （staffmsg_write_guard 与 answered/ticket_status 同守）。
--
-- 索引：告警面（列表 / 角标 / facets）按 alert_state 过滤，旧 0577 索引的
-- answered 维度已不匹配；新部分索引 (alert_state, alert_category, id DESC)。

ALTER TABLE staffmessages
    ADD COLUMN IF NOT EXISTS alert_state smallint NOT NULL DEFAULT 0
        CHECK (alert_state IN (0, 1));

UPDATE staffmessages
   SET alert_state = 1
 WHERE permission IS NOT NULL
   AND answered = 1
   AND alert_state = 0;

CREATE INDEX IF NOT EXISTS idx_staffmessages_alert_state
    ON staffmessages (alert_state, alert_category, id DESC)
 WHERE permission IS NOT NULL;
