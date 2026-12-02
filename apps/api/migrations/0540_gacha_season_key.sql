-- 0540 抽卡赛季键：gacha_season_key（2026-12-01）
--
-- 0234 建 `gacha_exchanges` 时把限次落在 UNIQUE(user_id, card_id,
-- season_key) 上，`season_key` 缺省 'all'，注释写「无赛季概念时的全期一次」。
-- 结果是赛季概念只在列上存在、没有任何运营入口——兑换一次即永久锁死，
-- 站长想「开新赛季让大家再兑一次」只能改代码重发。
--
-- 口径照抄 0247 的 arcade_season_key：「换赛季是运营动作，不该改代码重发」。
-- 键只决定**限次归属**：换一个新值，全体用户每卡可再兑换一次；旧赛季的
-- 兑换记录原样保留（唯一键含 season_key，天然归档）。不发券、不换卡池——
-- 卡池轮换是另一件事，别用赛季键兼职。
--
-- 缺省 'all' 而不是 'S1'：存量行全是 'all'，缺省对齐才不会一上线就给全站
-- 白送一次兑换。要开赛季时在后台把值改成 S1/S2/2026s3 之类即可。
--
-- 幂等：site_settings / settings_meta 双 ON CONFLICT DO NOTHING。
-- min_class 显式 98：不带该列会落建表缺省 99，站长号（98）反而只读
-- （0531 已实证，同坑别踩第二次）。

INSERT INTO site_settings (name, value, descr, grp) VALUES
('gacha_season_key', 'all',
 '抽卡赛季 key：兑换限次按此归档，换一个值即开新赛季', 'games')
ON CONFLICT (name) DO NOTHING;

INSERT INTO settings_meta (name, type, label_zh, label_en, hint, options,
                           group_key, card_order, min_class) VALUES
('gacha_season_key', 'text', '抽卡赛季 key', 'Gacha season key',
 '换一个值即开新赛季：每人每卡可再兑换一次，旧赛季记录保留。只收字母数字与 _-，1~16 字符（如 S1 / 2026s3）。它只管限次归属，不换卡池、不发券',
 '{"rule":"season_key","required":true}'::jsonb, '抽卡', 30, 98)
ON CONFLICT (name) DO NOTHING;
