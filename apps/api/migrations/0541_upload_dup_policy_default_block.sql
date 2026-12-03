-- 0541 同内容重复发布默认改为拦截（2026-12-03）
--
-- 站长口径：「我们项目默认应该就是需要同一个种子不能重复发布」。
-- 0286 落 upload_dup_policy 时出厂档取了 suggest（只提示不拦，等于当时
-- 现状），结果两站上线以来一直按「同内容可重发」运行，直到 12-02 站长
-- 问起才逐站手切 block——默认值与产品意图相反，新装/重置的站还会回到
-- suggest，本迁移把出厂档掰正。
--
-- 改两处 + 代码侧 fallback（本迁移管不到的第三处）：
--   ① site_settings 新装缺省：INSERT ON CONFLICT DO NOTHING，只影响还没
--      落这键的库（新装/重置）。
--   ② settings_meta 的 hint 文案：把「suggest（默认）」的旧口径改口。
--   ③ 代码 fallback（upload_precheck::dup_policy）：setting_str 第二参与
--      未登记档位的 warn 文案随本迁移同批改码。
--
-- 刻意**不** UPDATE 既有 site_settings 行：0286 种子行带 ON CONFLICT DO
-- NOTHING，库里能查到的行分不清「出厂值未动」还是「站长显式选过」，
-- 迁移覆盖存量行会踩掉运营决定（hxpt/百灵 12-02 已手切 block，值一致；
-- 若有站特意选了 suggest/group，升级后保持其选择）。

INSERT INTO site_settings (name, value, descr, grp) VALUES
  ('upload_dup_policy', 'block',
   '同内容（pieces_hash 命中）再次发布时的处置：suggest = 只提示不拦；'
   'block = 直接拒（默认口径：同一颗内容不许重复发布）；'
   'group = 自动并入既有聚合组。', 'torrent')
ON CONFLICT (name) DO NOTHING;

UPDATE settings_meta SET hint =
  'suggest = 只提示；block = 拒绝（默认口径：同一颗内容不许重复发布）；group = 自动并入既有聚合组。'
 WHERE name = 'upload_dup_policy';

-- min_class 显式 98（0531/0540 同坑：缺省落 99 站长号只读）
UPDATE settings_meta SET min_class = 98
 WHERE name = 'upload_dup_policy' AND min_class > 98;
