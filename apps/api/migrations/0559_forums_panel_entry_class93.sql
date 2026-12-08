-- 0559 后台「论坛管理」面板入口门槛 98 → 93（2026-12-08 第二轮各组实测）
--
-- 前情：0052 播种时该条目 min_class=99（sysop 专属），0472 把一批条目拉平到
-- 98（"98 近似站长"）。但权限键 forums.manage 自 0054 起就配在 **class 93**
-- （总版主），管理员(94)/主管(95) 更在其上。
--
-- 后果（2026-12-08 以各组身份实测）：93/94/95 调 GET /admin/forums、POST
-- /admin/forums/{id}/mods 全部 200（权限模型放行），/admin/forums 页面本身
-- 也能正常打开，但后台导航里**没有这个入口**——面板层是
-- `min_class <= $1 AND (perm_key IS NULL OR authz::can(perm_key))` 的 AND 口径，
-- min_class=98 把 93/94/95 全挡在门外。总版主要管版块只能手敲 URL。
--
-- 修法：min_class 降到 93，与 forums.manage 的授权等级对齐。权限仍由
-- perm_key='forums.manage' 守（92 级「论坛版主」等级与 forum_mod 角色没有
-- forums.manage，照样看不到入口），不放大任何人的实际权限。
-- 幂等：只改 tab_key='forums' 且 min_class > 93 的行。

BEGIN;

UPDATE staff_panel_entries
   SET min_class = 93
 WHERE tab_key = 'forums'
   AND min_class > 93;

-- 防呆：改完仍 > 93 说明 tab_key 被改名或有人手工抬回去，静默漏改就是
-- 下一个「有权限没入口」。
DO $$
DECLARE
    n int;
BEGIN
    SELECT count(*) INTO n FROM staff_panel_entries
     WHERE tab_key = 'forums' AND min_class > 93;
    IF n > 0 THEN
        RAISE EXCEPTION 'tab_key=forums 的 min_class 仍大于 93（% 行未纠正）', n;
    END IF;
END $$;

COMMIT;
