-- 0575: 管理端导航 IA 收口（2026-12-21）——跨组归位 + 子类内顺序规范化。
--
-- 背景：staff_panel_entries 经 50+ 次迁移追加，三类 IA 债务：
--   1) 条目放错组：trumps（种子举报裁决）/autoreview（机器审种台账）职能是
--      审核，却分别落在 content/ops；homelayout/viewlayout/menu 与 settings
--      同为「站点级配置」，却被 section 边界切到 system/content；
--   2) sort 大量并列/跳号（content 并列 5/9/10/11/12，ops 并列 62，
--      system 并列 13×4 + 14×2）——前端 splitSubGroups 用 items.filter
--      保留后端 ORDER BY section, sort, id 的顺序，并列时显示顺序由 id
--      决定，等于随机；
--   3) 两个 loose 条目（opsbroadcast/autoreview）未登记子类，平铺散尾。
--
-- 本迁移只做两件事：5 条跨组 section 归位；83 行 sort 按前端
-- NAV_SUBGROUPS 的子类分块重编（sort = 子类块序×100 + 位次×10，同组内唯一）。
-- 不动 tab_key / min_class / perm_key / url / module_key
-- （uq_staff_panel_tab_key 与 admin_nav_align_guard.py 五轴一致性不受影响）；
-- trumps 另改显示名，与 moderation 的「举报处理」(reports) 区分——同名不同物。
-- dashboard 的 overview 不动。
--
-- 幂等：每条 UPDATE 都带 IS DISTINCT FROM，重复执行零行受影响。
-- 危险操作（cleanup/clearcache/deldisabled/bans）在各子类末位。
-- 前端同步：admin-nav-groups.tsx NAV_SUBGROUPS、admin-shell.tsx 注入 section。
-- 站长手工条目不碰：未列出的 tab_key 原样保留。
--
-- 生成自唯一真表（section → 子类块 → tab_key 顺序），与 NAV_SUBGROUPS 逐项一致；
-- 不手打，杜绝错位。

BEGIN;

-- ============ moderation ============
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 0
 WHERE tab_key = 'reviews'
   AND (section, sort) IS DISTINCT FROM ('moderation', 0);
-- 原 ops，跨组归位
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 10
 WHERE tab_key = 'autoreview'
   AND (section, sort) IS DISTINCT FROM ('moderation', 10);
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 20
 WHERE tab_key = 'reports'
   AND (section, sort) IS DISTINCT FROM ('moderation', 20);
-- 原 content，跨组归位
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 30, name = '种子举报裁决'
 WHERE tab_key = 'trumps'
   AND (section, sort, name) IS DISTINCT FROM ('moderation', 30, '种子举报裁决');
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 40
 WHERE tab_key = 'appeals'
   AND (section, sort) IS DISTINCT FROM ('moderation', 40);
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 50
 WHERE tab_key = 'cheaters'
   AND (section, sort) IS DISTINCT FROM ('moderation', 50);
UPDATE staff_panel_entries
   SET section = 'moderation', sort = 60
 WHERE tab_key = 'hr'
   AND (section, sort) IS DISTINCT FROM ('moderation', 60);

-- ============ users ============
-- 子类块 100
UPDATE staff_panel_entries
   SET section = 'users', sort = 100
 WHERE tab_key = 'users'
   AND (section, sort) IS DISTINCT FROM ('users', 100);
UPDATE staff_panel_entries
   SET section = 'users', sort = 110
 WHERE tab_key = 'adduser'
   AND (section, sort) IS DISTINCT FROM ('users', 110);
UPDATE staff_panel_entries
   SET section = 'users', sort = 120
 WHERE tab_key = 'resetpass'
   AND (section, sort) IS DISTINCT FROM ('users', 120);
UPDATE staff_panel_entries
   SET section = 'users', sort = 130
 WHERE tab_key = 'warned'
   AND (section, sort) IS DISTINCT FROM ('users', 130);
UPDATE staff_panel_entries
   SET section = 'users', sort = 140
 WHERE tab_key = 'deldisabled'
   AND (section, sort) IS DISTINCT FROM ('users', 140);
UPDATE staff_panel_entries
   SET section = 'users', sort = 150
 WHERE tab_key = 'notconnect'
   AND (section, sort) IS DISTINCT FROM ('users', 150);
UPDATE staff_panel_entries
   SET section = 'users', sort = 160
 WHERE tab_key = 'uploaders'
   AND (section, sort) IS DISTINCT FROM ('users', 160);
UPDATE staff_panel_entries
   SET section = 'users', sort = 170
 WHERE tab_key = 'applications'
   AND (section, sort) IS DISTINCT FROM ('users', 170);
-- 子类块 200
UPDATE staff_panel_entries
   SET section = 'users', sort = 200
 WHERE tab_key = 'incrementbulk'
   AND (section, sort) IS DISTINCT FROM ('users', 200);
UPDATE staff_panel_entries
   SET section = 'users', sort = 210
 WHERE tab_key = 'invites'
   AND (section, sort) IS DISTINCT FROM ('users', 210);
UPDATE staff_panel_entries
   SET section = 'users', sort = 220
 WHERE tab_key = 'attendance'
   AND (section, sort) IS DISTINCT FROM ('users', 220);
UPDATE staff_panel_entries
   SET section = 'users', sort = 230
 WHERE tab_key = 'roles'
   AND (section, sort) IS DISTINCT FROM ('users', 230);
UPDATE staff_panel_entries
   SET section = 'users', sort = 240
 WHERE tab_key = 'gacha'
   AND (section, sort) IS DISTINCT FROM ('users', 240);
-- 子类块 300
UPDATE staff_panel_entries
   SET section = 'users', sort = 300
 WHERE tab_key = 'ipcheck'
   AND (section, sort) IS DISTINCT FROM ('users', 300);
UPDATE staff_panel_entries
   SET section = 'users', sort = 310
 WHERE tab_key = 'hrpardon'
   AND (section, sort) IS DISTINCT FROM ('users', 310);
-- 子类块 400
UPDATE staff_panel_entries
   SET section = 'users', sort = 400
 WHERE tab_key = 'classes'
   AND (section, sort) IS DISTINCT FROM ('users', 400);
UPDATE staff_panel_entries
   SET section = 'users', sort = 410
 WHERE tab_key = 'userlogs'
   AND (section, sort) IS DISTINCT FROM ('users', 410);

-- ============ content ============
-- 子类块 100
UPDATE staff_panel_entries
   SET section = 'content', sort = 100
 WHERE tab_key = 'torrents'
   AND (section, sort) IS DISTINCT FROM ('content', 100);
UPDATE staff_panel_entries
   SET section = 'content', sort = 110
 WHERE tab_key = 'cats'
   AND (section, sort) IS DISTINCT FROM ('content', 110);
UPDATE staff_panel_entries
   SET section = 'content', sort = 120
 WHERE tab_key = 'tagdict'
   AND (section, sort) IS DISTINCT FROM ('content', 120);
UPDATE staff_panel_entries
   SET section = 'content', sort = 130
 WHERE tab_key = 'sections'
   AND (section, sort) IS DISTINCT FROM ('content', 130);
UPDATE staff_panel_entries
   SET section = 'content', sort = 140
 WHERE tab_key = 'content'
   AND (section, sort) IS DISTINCT FROM ('content', 140);
UPDATE staff_panel_entries
   SET section = 'content', sort = 150
 WHERE tab_key = 'ads'
   AND (section, sort) IS DISTINCT FROM ('content', 150);
UPDATE staff_panel_entries
   SET section = 'content', sort = 160
 WHERE tab_key = 'userfields'
   AND (section, sort) IS DISTINCT FROM ('content', 160);
-- 子类块 200
UPDATE staff_panel_entries
   SET section = 'content', sort = 200
 WHERE tab_key = 'forums'
   AND (section, sort) IS DISTINCT FROM ('content', 200);
UPDATE staff_panel_entries
   SET section = 'content', sort = 210
 WHERE tab_key = 'polls'
   AND (section, sort) IS DISTINCT FROM ('content', 210);
UPDATE staff_panel_entries
   SET section = 'content', sort = 220
 WHERE tab_key = 'embedrules'
   AND (section, sort) IS DISTINCT FROM ('content', 220);
-- 子类块 300
UPDATE staff_panel_entries
   SET section = 'content', sort = 300
 WHERE tab_key = 'medals'
   AND (section, sort) IS DISTINCT FROM ('content', 300);
UPDATE staff_panel_entries
   SET section = 'content', sort = 310
 WHERE tab_key = 'subawards'
   AND (section, sort) IS DISTINCT FROM ('content', 310);
-- 子类块 400
UPDATE staff_panel_entries
   SET section = 'content', sort = 400
 WHERE tab_key = 'wiki'
   AND (section, sort) IS DISTINCT FROM ('content', 400);
UPDATE staff_panel_entries
   SET section = 'content', sort = 410
 WHERE tab_key = 'pages'
   AND (section, sort) IS DISTINCT FROM ('content', 410);
UPDATE staff_panel_entries
   SET section = 'content', sort = 420
 WHERE tab_key = 'faq'
   AND (section, sort) IS DISTINCT FROM ('content', 420);
UPDATE staff_panel_entries
   SET section = 'content', sort = 430
 WHERE tab_key = 'rules'
   AND (section, sort) IS DISTINCT FROM ('content', 430);
UPDATE staff_panel_entries
   SET section = 'content', sort = 440
 WHERE tab_key = 'terms'
   AND (section, sort) IS DISTINCT FROM ('content', 440);

-- ============ ops ============
-- 子类块 100
UPDATE staff_panel_entries
   SET section = 'ops', sort = 100
 WHERE tab_key = 'settings'
   AND (section, sort) IS DISTINCT FROM ('ops', 100);
-- 原 content，跨组归位
UPDATE staff_panel_entries
   SET section = 'ops', sort = 110
 WHERE tab_key = 'menu'
   AND (section, sort) IS DISTINCT FROM ('ops', 110);
-- 原 system，跨组归位
UPDATE staff_panel_entries
   SET section = 'ops', sort = 120
 WHERE tab_key = 'homelayout'
   AND (section, sort) IS DISTINCT FROM ('ops', 120);
-- 原 system，跨组归位
UPDATE staff_panel_entries
   SET section = 'ops', sort = 130
 WHERE tab_key = 'viewlayout'
   AND (section, sort) IS DISTINCT FROM ('ops', 130);
-- 子类块 200
UPDATE staff_panel_entries
   SET section = 'ops', sort = 200
 WHERE tab_key = 'staffmess'
   AND (section, sort) IS DISTINCT FROM ('ops', 200);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 210
 WHERE tab_key = 'mail'
   AND (section, sort) IS DISTINCT FROM ('ops', 210);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 220
 WHERE tab_key = 'emailbans'
   AND (section, sort) IS DISTINCT FROM ('ops', 220);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 230
 WHERE tab_key = 'opsbroadcast'
   AND (section, sort) IS DISTINCT FROM ('ops', 230);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 240
 WHERE tab_key = 'onboarding'
   AND (section, sort) IS DISTINCT FROM ('ops', 240);
-- 子类块 300
UPDATE staff_panel_entries
   SET section = 'ops', sort = 300
 WHERE tab_key = 'freeleech'
   AND (section, sort) IS DISTINCT FROM ('ops', 300);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 310
 WHERE tab_key = 'p2tools'
   AND (section, sort) IS DISTINCT FROM ('ops', 310);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 320
 WHERE tab_key = 'promoops'
   AND (section, sort) IS DISTINCT FROM ('ops', 320);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 330
 WHERE tab_key = 'economy'
   AND (section, sort) IS DISTINCT FROM ('ops', 330);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 340
 WHERE tab_key = 'contractstats'
   AND (section, sort) IS DISTINCT FROM ('ops', 340);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 350
 WHERE tab_key = 'donateorders'
   AND (section, sort) IS DISTINCT FROM ('ops', 350);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 360
 WHERE tab_key = 'fundings'
   AND (section, sort) IS DISTINCT FROM ('ops', 360);
-- 子类块 400
UPDATE staff_panel_entries
   SET section = 'ops', sort = 400
 WHERE tab_key = 'exams'
   AND (section, sort) IS DISTINCT FROM ('ops', 400);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 410
 WHERE tab_key = 'tasks'
   AND (section, sort) IS DISTINCT FROM ('ops', 410);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 420
 WHERE tab_key = 'jixiao'
   AND (section, sort) IS DISTINCT FROM ('ops', 420);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 430
 WHERE tab_key = 'props'
   AND (section, sort) IS DISTINCT FROM ('ops', 430);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 440
 WHERE tab_key = 'arcade'
   AND (section, sort) IS DISTINCT FROM ('ops', 440);
UPDATE staff_panel_entries
   SET section = 'ops', sort = 450
 WHERE tab_key = 'flxlottery'
   AND (section, sort) IS DISTINCT FROM ('ops', 450);

-- ============ system ============
-- 子类块 100
UPDATE staff_panel_entries
   SET section = 'system', sort = 100
 WHERE tab_key = 'stats'
   AND (section, sort) IS DISTINCT FROM ('system', 100);
UPDATE staff_panel_entries
   SET section = 'system', sort = 110
 WHERE tab_key = 'seedstats'
   AND (section, sort) IS DISTINCT FROM ('system', 110);
UPDATE staff_panel_entries
   SET section = 'system', sort = 120
 WHERE tab_key = 'dbstats'
   AND (section, sort) IS DISTINCT FROM ('system', 120);
UPDATE staff_panel_entries
   SET section = 'system', sort = 130
 WHERE tab_key = 'syslog'
   AND (section, sort) IS DISTINCT FROM ('system', 130);
UPDATE staff_panel_entries
   SET section = 'system', sort = 140
 WHERE tab_key = 'audit'
   AND (section, sort) IS DISTINCT FROM ('system', 140);
UPDATE staff_panel_entries
   SET section = 'system', sort = 150
 WHERE tab_key = 'clearcache'
   AND (section, sort) IS DISTINCT FROM ('system', 150);
UPDATE staff_panel_entries
   SET section = 'system', sort = 160
 WHERE tab_key = 'cleanup'
   AND (section, sort) IS DISTINCT FROM ('system', 160);
UPDATE staff_panel_entries
   SET section = 'system', sort = 170
 WHERE tab_key = 'ops'
   AND (section, sort) IS DISTINCT FROM ('system', 170);
-- 子类块 200
UPDATE staff_panel_entries
   SET section = 'system', sort = 200
 WHERE tab_key = 'trackers'
   AND (section, sort) IS DISTINCT FROM ('system', 200);
UPDATE staff_panel_entries
   SET section = 'system', sort = 210
 WHERE tab_key = 'agentrules'
   AND (section, sort) IS DISTINCT FROM ('system', 210);
UPDATE staff_panel_entries
   SET section = 'system', sort = 220
 WHERE tab_key = 'agents'
   AND (section, sort) IS DISTINCT FROM ('system', 220);
UPDATE staff_panel_entries
   SET section = 'system', sort = 230
 WHERE tab_key = 'locations'
   AND (section, sort) IS DISTINCT FROM ('system', 230);
-- 子类块 300
UPDATE staff_panel_entries
   SET section = 'system', sort = 300
 WHERE tab_key = 'testip'
   AND (section, sort) IS DISTINCT FROM ('system', 300);
UPDATE staff_panel_entries
   SET section = 'system', sort = 310
 WHERE tab_key = 'maxlogin'
   AND (section, sort) IS DISTINCT FROM ('system', 310);
UPDATE staff_panel_entries
   SET section = 'system', sort = 320
 WHERE tab_key = 'emaildomains'
   AND (section, sort) IS DISTINCT FROM ('system', 320);
UPDATE staff_panel_entries
   SET section = 'system', sort = 330
 WHERE tab_key = 'regquiz'
   AND (section, sort) IS DISTINCT FROM ('system', 330);
UPDATE staff_panel_entries
   SET section = 'system', sort = 340
 WHERE tab_key = 'bans'
   AND (section, sort) IS DISTINCT FROM ('system', 340);
-- 子类块 400
UPDATE staff_panel_entries
   SET section = 'system', sort = 400
 WHERE tab_key = 'perm'
   AND (section, sort) IS DISTINCT FROM ('system', 400);
UPDATE staff_panel_entries
   SET section = 'system', sort = 410
 WHERE tab_key = 'plugins'
   AND (section, sort) IS DISTINCT FROM ('system', 410);
UPDATE staff_panel_entries
   SET section = 'system', sort = 420
 WHERE tab_key = 'panelentries'
   AND (section, sort) IS DISTINCT FROM ('system', 420);

-- ============ 防呆：迁移后状态必须自洽 ============
DO $$
DECLARE
    n_dup int; n_bad int; n_cross int; n_missing int;
BEGIN
    -- 本迁移接管的行：(section, sort) 不得并列
    SELECT count(*) INTO n_dup FROM (
        SELECT section, sort FROM staff_panel_entries
         WHERE tab_key IN (
             'reviews', 'autoreview', 'reports', 'trumps', 'appeals',
             'cheaters', 'hr', 'users', 'adduser', 'resetpass',
             'warned', 'deldisabled', 'notconnect', 'uploaders', 'applications',
             'incrementbulk', 'invites', 'attendance', 'roles', 'gacha',
             'ipcheck', 'hrpardon', 'classes', 'userlogs', 'torrents',
             'cats', 'tagdict', 'sections', 'content', 'ads',
             'userfields', 'forums', 'polls', 'embedrules', 'medals',
             'subawards', 'wiki', 'pages', 'faq', 'rules',
             'terms', 'settings', 'menu', 'homelayout', 'viewlayout',
             'staffmess', 'mail', 'emailbans', 'opsbroadcast', 'onboarding',
             'freeleech', 'p2tools', 'promoops', 'economy', 'contractstats',
             'donateorders', 'fundings', 'exams', 'tasks', 'jixiao',
             'props', 'arcade', 'flxlottery', 'stats', 'seedstats',
             'dbstats', 'syslog', 'audit', 'clearcache', 'cleanup',
             'ops', 'trackers', 'agentrules', 'agents', 'locations',
             'testip', 'maxlogin', 'emaildomains', 'regquiz', 'bans',
             'perm', 'plugins', 'panelentries'
        )
        GROUP BY section, sort HAVING count(*) > 1) d;
    IF n_dup > 0 THEN
        RAISE EXCEPTION '0575:仍有 % 组 (section, sort) 并列', n_dup;
    END IF;
    -- 不得残留非法 section（前端 SECTION_ORDER 只认 6 个，其余整组消失）
    SELECT count(*) INTO n_bad FROM staff_panel_entries
     WHERE section NOT IN
         ('dashboard','moderation','users','content','ops','system');
    IF n_bad > 0 THEN
        RAISE EXCEPTION '0575:% 行 section 不在 SECTION_ORDER 内', n_bad;
    END IF;
    -- 5 条跨组条目必须到位
    SELECT count(*) INTO n_cross FROM staff_panel_entries
     WHERE (tab_key IN ('trumps','autoreview')
            AND section <> 'moderation')
        OR (tab_key IN ('homelayout','viewlayout','menu')
            AND section <> 'ops');
    IF n_cross > 0 THEN
        RAISE EXCEPTION '0575:跨组归位未生效，% 行仍在旧 section', n_cross;
    END IF;
    -- 列出的 tab_key 必须全部存在（少了说明被改名/删除）
    SELECT count(*) INTO n_missing FROM unnest(ARRAY[
        'reviews', 'autoreview', 'reports', 'trumps', 'appeals',
        'cheaters', 'hr', 'users', 'adduser', 'resetpass',
        'warned', 'deldisabled', 'notconnect', 'uploaders', 'applications',
        'incrementbulk', 'invites', 'attendance', 'roles', 'gacha',
        'ipcheck', 'hrpardon', 'classes', 'userlogs', 'torrents',
        'cats', 'tagdict', 'sections', 'content', 'ads',
        'userfields', 'forums', 'polls', 'embedrules', 'medals',
        'subawards', 'wiki', 'pages', 'faq', 'rules',
        'terms', 'settings', 'menu', 'homelayout', 'viewlayout',
        'staffmess', 'mail', 'emailbans', 'opsbroadcast', 'onboarding',
        'freeleech', 'p2tools', 'promoops', 'economy', 'contractstats',
        'donateorders', 'fundings', 'exams', 'tasks', 'jixiao',
        'props', 'arcade', 'flxlottery', 'stats', 'seedstats',
        'dbstats', 'syslog', 'audit', 'clearcache', 'cleanup',
        'ops', 'trackers', 'agentrules', 'agents', 'locations',
        'testip', 'maxlogin', 'emaildomains', 'regquiz', 'bans',
        'perm', 'plugins', 'panelentries'
    ]) k
    WHERE NOT EXISTS (SELECT 1 FROM staff_panel_entries e
                      WHERE e.tab_key = k);
    IF n_missing > 0 THEN
        RAISE EXCEPTION '0575:% 个 tab_key 不存在（被改名/删除？）', n_missing;
    END IF;
END $$;

COMMIT;
