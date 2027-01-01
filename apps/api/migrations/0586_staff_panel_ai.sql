-- 0586_staff_panel_ai.sql
-- 管理台导航：AI 助手（2027-01-01，路 B「管理端点直连」）。
--
-- 后台落了 POST /admin/ai/run（群发文案起草 / 审种辅助 / 作弊巡检解读，
-- prompt 模板在服务端，LLM 调用走 llm.rs async 版），但管理台没有入口
-- ——`?tool=X` 能不能渲染取决于三源对齐（DB staff_panel_entries.tab_key /
-- web ToolTab 联合类型 / STAFF_TOOL_TABS），缺 DB 行则导航里看不见。
-- 本迁移补 DB 侧一行；幂等（tab_key 已存在则跳过）。
--
-- ⚠️ LLM 能力默认关闭：未配 LLM_BASE_URL / LLM_API_KEY 时端点返回
-- 明确的「未配置」文案，面板可见但不可用——导航项常驻是预期行为。
--
-- section 取 system（与 regquiz/emaildomains 同域）；sort 取 17
-- （system 域现用 0..16，避免与 regquiz(16) 撞序）。

BEGIN;

INSERT INTO staff_panel_entries
    (panel, name, url, info, sort, section, min_class, tab_key,
     perm_key)
SELECT 'admin', 'AI 助手', '/admin?tool=ai',
       'LLM 辅助：群发文案起草 / 审种辅助 / 作弊巡检解读 / 裁决队列辅助（接入配置在 设置中心 → AI 助手）',
       17, 'system', 90, 'ai', 'settings.manage'
WHERE NOT EXISTS (
    SELECT 1 FROM staff_panel_entries WHERE tab_key = 'ai'
);

COMMIT;
