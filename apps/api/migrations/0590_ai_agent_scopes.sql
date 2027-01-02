-- 0590_ai_agent_scopes.sql
-- AI 管理中枢（A 只读辅助扩充 + B 站长授权范围内的 AI 代管）。
--
-- 安全姿态：
--   * 总开关 ai_agent_enabled 与四个范围开关全部默认 'no'（全关）——
--     未在设置中心显式开启前，AI 只能只读分析/出提案，绝不写业务数据；
--   * 执行档位 ai_exec_mode 默认 'confirm'（AI 出提案，管理员勾选确认后
--     才执行）；'auto' 才允许 AI 当轮自动执行（仍受范围开关、目标候选
--     白名单、单次条数上限、原业务权限与状态守卫约束）；
--   * 字段 min_class 显式写 98（与 payment_key / settings.manage 对齐）。
-- 全程幂等（ON CONFLICT DO UPDATE / IF NOT EXISTS）。

BEGIN;

INSERT INTO site_settings (name, value, descr, grp) VALUES
('ai_agent_enabled', 'no', 'AI 执行总开关（默认关）', 'ai'),
('ai_exec_mode', 'confirm', 'AI 执行档位：confirm 先提案确认 / auto 自动执行', 'ai'),
('ai_max_actions', '5', 'AI 单次最大执行动作条数（1~20）', 'ai'),
('ai_scope_review', 'no', 'AI 管理范围：审种（通过/拒绝待审种子）', 'ai'),
('ai_scope_trumps', 'no', 'AI 管理范围：举报裁决（采纳会淘汰被举报种）', 'ai'),
('ai_scope_tickets', 'no', 'AI 管理范围：站务工单（回信并发私信/关闭已答复单）', 'ai'),
('ai_scope_cheat', 'no', 'AI 管理范围：反作弊案件协同（认领/释放/备注，不含封禁）', 'ai')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta
  (name, type, label_zh, label_en, hint, min, max, step, options,
   group_key, card_order, min_class)
VALUES
('ai_agent_enabled', 'yesno', 'AI 代管总开关', 'AI agent master switch',
 '默认关闭。开启后 AI 才能在下方已授权的管理范围内动手执行；关闭时即使点「自动执行」也会只出只读提案',
 NULL, NULL, NULL, NULL, '执行范围与权限', 1, 98),
('ai_exec_mode', 'enum', '执行档位', 'Execution mode',
 'confirm = AI 先给提案，管理员在 AI 助手页勾选确认后才执行；auto = 已开启范围内 AI 分析后直接执行',
 NULL, NULL, NULL,
 '[{"v":"confirm","l":"先出提案确认"},{"v":"auto","l":"范围内自动执行"}]'::jsonb,
 '执行范围与权限', 2, 98),
('ai_max_actions', 'number', '单次最大动作数', 'Max actions per run',
 '每轮 AI 最多执行多少条业务动作（1~20，防失控批量误伤）',
 1, 20, 1, NULL, '执行范围与权限', 3, 98),
('ai_scope_review', 'yesno', '范围① 审种管理', 'Scope: torrent review',
 '允许 AI 建议/执行待审种子的通过与拒绝。走原有审种用例（自审拦截、信用分、日志、发信通知全部保留）',
 NULL, NULL, NULL, NULL, '执行范围与权限', 4, 98),
('ai_scope_trumps', 'yesno', '范围② 举报裁决', 'Scope: trump resolve',
 '允许 AI 裁决待裁决举报。注意：采纳举报会把被举报种子下架（approval=2）并收口同种其余 pending 单',
 NULL, NULL, NULL, NULL, '执行范围与权限', 5, 98),
('ai_scope_tickets', 'yesno', '范围③ 站务工单', 'Scope: staff tickets',
 '允许 AI 回复用户来信（发站内私信并置已答复）、或关闭已答复且无未读追问的工单',
 NULL, NULL, NULL, NULL, '执行范围与权限', 6, 98),
('ai_scope_cheat', 'yesno', '范围④ 反作弊协同', 'Scope: cheat case triage',
 '允许 AI 认领/释放反作弊案件、写入处理备注。封禁、停权、扣流量等处罚永不开放给 AI，始终由管理员决定',
 NULL, NULL, NULL, NULL, '执行范围与权限', 7, 98)
ON CONFLICT (name) DO UPDATE
  SET type = EXCLUDED.type, label_zh = EXCLUDED.label_zh,
      label_en = EXCLUDED.label_en, hint = EXCLUDED.hint,
      min = EXCLUDED.min, max = EXCLUDED.max, step = EXCLUDED.step,
      options = EXCLUDED.options, group_key = EXCLUDED.group_key,
      card_order = EXCLUDED.card_order, min_class = EXCLUDED.min_class;

CREATE TABLE IF NOT EXISTS ai_action_runs (
    id          BIGSERIAL PRIMARY KEY,
    actor_id    BIGINT NOT NULL REFERENCES users(id),
    task        TEXT NOT NULL,
    mode        TEXT NOT NULL,
    summary     TEXT NOT NULL DEFAULT '',
    results     JSONB NOT NULL DEFAULT '[]'::jsonb,
    model_route TEXT NOT NULL DEFAULT '',
    ms          BIGINT NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_action_runs_id_desc
  ON ai_action_runs (id DESC);

COMMIT;
