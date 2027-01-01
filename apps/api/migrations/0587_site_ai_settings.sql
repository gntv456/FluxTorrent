-- 0587_site_ai_settings.sql
-- 管理后台可配置 AI 接入（2027-01-02）：把 LLM 三键从环境变量搬进设置中心。
--
-- 设计（对齐 0114 支付网关范本）：
--   * site_settings 新分区 grp='ai'（设置中心新页签「AI 助手」，分区名
--     登记在 settings_http/meta.rs group_label / DEFAULT_GROUP_ORDER）；
--   * llm_api_key 为 password + secret：GET 回掩码、留空保持不变
--     （site_put / settings_groups_put 通用逻辑）；
--   * 读取口径（llm.rs / repo::admin_ai::llm_settings）：**DB 非空优先，
--     环境变量兜底**——已用 env 的站点零改动可用；设置中心填入后即时
--     生效（每次 AI 调用读一次，调用频度低不设缓存）；
--   * 默认全空 = 未配置：面板/端点返回明确文案（行为不变）。

BEGIN;

INSERT INTO site_settings (name, value, descr, grp) VALUES
('llm_base_url', '', 'LLM 接入地址（OpenAI 兼容根，不带 /chat/completions）', 'ai'),
('llm_api_key', '', 'LLM API Key（密文）', 'ai'),
('llm_route', '', '模型路由（例：openai/gpt-4o-mini；空 = 缺省 openai/gpt-4o-mini）', 'ai')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta (name, type, label_zh, label_en, hint, secret, group_key, card_order) VALUES
('llm_base_url', 'text', '接入地址', 'LLM base URL',
 'OpenAI 兼容端点根，不带 /chat/completions 后缀。留空时回落环境变量 LLM_BASE_URL',
 false, 'LLM 接入', 1),
('llm_api_key', 'password', 'API Key', 'LLM API key',
 '密文保存；GET 只回「已设置」状态，留空提交保持原值。留空时回落环境变量 LLM_API_KEY',
 true, 'LLM 接入', 2),
('llm_route', 'text', '模型路由', 'LLM route',
 '形如 openai/gpt-4o-mini 或 anthropic/claude-sonnet。留空 = 缺省 openai/gpt-4o-mini',
 false, 'LLM 接入', 3)
ON CONFLICT (name) DO UPDATE
  SET type = EXCLUDED.type, label_zh = EXCLUDED.label_zh, label_en = EXCLUDED.label_en,
      hint = EXCLUDED.hint, secret = EXCLUDED.secret,
      group_key = EXCLUDED.group_key, card_order = EXCLUDED.card_order;

COMMIT;
