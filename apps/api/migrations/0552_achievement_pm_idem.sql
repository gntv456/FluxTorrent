-- 0552 成就 PM 通知幂等键（2026-12-05 二阶段 S7）
--
-- 背景：achievement_grant 的「本轮新达标」判定靠
--   NOT EXISTS (SELECT 1 FROM messages WHERE subject='成就达成'
--               AND body LIKE '%「' || code || '」%')
-- 对 messages 全表（现 2 万行）逐行 LIKE——消息量随站点增长线性劣化，
-- 且 body 文案改一个字就永久重发。messages 有 params jsonb 列（未用），
-- 加部分索引 + 结构化判等即可幂等化，零 schema 变更。

-- 部分索引：只盖成就通知（行数占比极小，体积可忽略）
CREATE INDEX IF NOT EXISTS idx_messages_achievement_pm
    ON messages (receiver_id, params)
    WHERE subject = '成就达成' AND params IS NOT NULL;

COMMENT ON INDEX idx_messages_achievement_pm IS
  '0552 成就 PM 幂等判等：params->>''def_code'' = code；worker achv_dormant 同步切换';
