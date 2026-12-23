-- 0578: staffmessage_notes —— 工单追问（信箱重设计 2026-12-23）
--
-- 背景：staffmessages 一行一单，用户来信一个字段（body）、管理组答复
-- 一个字段（answer），没有往来。用户在拿到答复后若还有问题，只能去
-- /contactstaff 再提一张新单——值班员看不到上下文，用户要重述一遍。
--
-- 做法：追问单独落一张子表，**不**往 body 追加文本（会破坏 /staffmessages
-- 列表摘要与现有读侧），也不改 answer 的语义（它继续表示「最新一次答复」）。
-- 工单的往来时间线 = 首次来信(body) + 本表按时间排列的追问 + 最新答复
-- (answer/answered_at)。
--
-- 追问后工单状态由接口层推回「处理中」（见 community_http/ticket_note.rs），
-- 于是重新进值班员的待答复队列；等待时长改从最后一条追问起算。
--
-- 约束：
--   · 一张工单下的追问按 (staffmessage_id, id) 可整段取出；
--   · sender_user_id 可空：删号置空的口径与 staffmessages.user_id 对齐。

CREATE TABLE IF NOT EXISTS staffmessage_notes (
    id               bigserial PRIMARY KEY,
    staffmessage_id  bigint NOT NULL REFERENCES staffmessages(id) ON DELETE CASCADE,
    sender_user_id   bigint,
    body             text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staffmessage_notes_ticket
    ON staffmessage_notes (staffmessage_id, id);

-- staffmessages.last_answer_at —— **每一次**答复都刷新的「最近答复时间」。
--
-- 为什么不用现有的 answered_at：它是 COALESCE(answered_at, now())，保留的是
-- **首次**答复时间（审计口径，repo/staff_ticket::advance 不覆盖它）。有了
-- 追问之后的第二轮、第三轮答复，首次答复时间就回答不了「我上一条追问
-- 有没有人回」——本地端到端断言抓到过：第二轮答复成功后 note_pending
-- 仍为 1，用户被永久锁在「等待答复」里追不了下一条。
--
-- 「未答复的追问」= created_at > last_answer_at；回填取 answered_at（上线前
-- 所有答复都是首轮，两者相等）。

ALTER TABLE staffmessages
    ADD COLUMN IF NOT EXISTS last_answer_at timestamptz;

UPDATE staffmessages
   SET last_answer_at = answered_at
 WHERE answered_at IS NOT NULL AND last_answer_at IS NULL;
