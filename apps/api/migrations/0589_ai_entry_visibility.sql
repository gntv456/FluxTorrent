-- 0589_ai_entry_visibility.sql
-- AI 助手入口与权限可见性修正（2027-01-02，热修固化）：
--
-- 背景：dev.45 上线后站长反馈「没找到入口」，线上排查出三处叠加原因：
--   1. 0587 未显式写 settings_meta.min_class，吃到列默认值 99（而
--      payment_key 与「站点设定」入口都是 98）——class 98 的站长有
--      settings.manage 能看到字段，保存却被拦「无权修改该字段」。
--   2. 「AI 助手」导航落在 system 组末尾松散区，该组默认折叠且排在最底；
--      挪到 ops 组紧跟「站点设定」（sort=105，介于 settings=100 与
--      menu=110 之间），并由前端 NAV_SUBGROUPS.opsSettings 挂进子组。
--   3. 文案写「设置中心」，但左侧导航真实名称是「站点设定」，对齐命名。
--
-- 全部幂等 UPDATE（两站上线时已先行热执行同样语句，sqlx 首跑再执行结果一致）。

BEGIN;

UPDATE settings_meta
   SET min_class = 98
 WHERE name IN ('llm_base_url', 'llm_api_key', 'llm_route');

UPDATE staff_panel_entries
   SET section = 'ops',
       sort = 105,
       info = 'LLM 辅助：群发文案 / 审种 / 巡检 / 裁决（接入在 站点设定 → AI 助手）'
 WHERE tab_key = 'ai';

COMMIT;
