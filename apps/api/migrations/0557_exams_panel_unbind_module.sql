-- 0557 后台「考核配置」面板项去掉模块键绑定（2026-12-04）
--
-- 前情：0196 把 staff_panel_entries.tab_key='exams' 的 module_key 绑成 'exams'
-- （注册表名「新人考核」）；0558 一度改成 'jixiao'。两者都不对：
--
--   「考核配置」= 考核岗位类型表（底薪 / 达标门槛 / 加成规则），是绩效
--   体系的**配置页**，0063 建立、0106 拆出绩效面板时明确留在本页面。它既
--   不属于「新人考核」，也不该被「绩效考核」的运行开关连坐——模块开关是
--   **前台功能**开关（导航/页面/API），后台配置页不该被前台功能关掉而消失。
--
-- 后果（2026-12-04 百灵实证）：module_exams=no 且 module_jixiao=no 时，管理员
-- 在「考核与激励」里既看不到「考核配置」也看不到「绩效考核」，无法给工作组
-- 岗位配底薪，只能直敲 /admin?tool=exams。这是「配置入口被运行开关绑架」。
--
-- 本仓既有口径：staff_panel_entries.module_key 为 NULL/'' 的条目恒显示
-- （module_on_sql，modules.rs:156），「分类/维度/标签/菜单/审核」等建站核心项
-- 都走 NULL。配置页按同一口径处理。
--
-- 修法：module_key 置 NULL。入口恒在，权限仍由 min_class(93) + perm_key 守。
-- 幂等：只改 tab_key='exams' 且 module_key 非 NULL 的行。

BEGIN;

UPDATE staff_panel_entries
   SET module_key = NULL
 WHERE tab_key = 'exams'
   AND module_key IS NOT NULL;

-- 防呆：纠正后仍挂在模块键上说明 tab_key 被改名，静默漏改就是下一个
-- 「关模块即找不到配置入口」。
DO $$
DECLARE
    n int;
BEGIN
    SELECT count(*) INTO n FROM staff_panel_entries
     WHERE tab_key = 'exams' AND module_key IS NOT NULL;
    IF n > 0 THEN
        RAISE EXCEPTION 'tab_key=exams 的 module_key 仍非 NULL（% 行未纠正）', n;
    END IF;
END $$;

COMMIT;
