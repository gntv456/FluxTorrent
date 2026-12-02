-- 0536_xiyou_60.sql — 抽卡内容系列「西游·取经路」：60 神魔卡牌种子 + 专属池
--
-- 内容进包纪律（0228 头注 / 0532 头注 / 0533 头注同口径）：机制在代码，卡牌词汇
-- 与卡池配置走本迁移 SQL；系列绑定沿用 0228 预留列 series_kind='gacha_series' +
-- series_value=gacha_series.id。卡面原画（art_asset）留空，前端回退现有符号
-- SVG 壳；原画素材到位后按 key 回填 art_asset（0537），不改表结构。
--
-- 名单口径：依《西游记》取经主线实名角色，师徒五人 + 佛仙两界 + 八十一难主要
-- 妖魔，key 末三位 = 次序（xiyou-001 … xiyou-060），无占位虚构角色。
--
-- 稀有度分层（档内按 sort 次序）：
--   LR  3  ：孙悟空 · 唐三藏 · 如来佛祖（取经核心与至高）
--   UR  6  ：猪八戒 · 沙悟净 · 白龙马 · 观音 · 二郎神 · 牛魔王
--   SSR 12 ：菩提祖师、太上老君、玉帝、哪吒、托塔天王、镇元大仙、红孩儿、
--            铁扇公主、白骨夫人、大鹏金翅雕、六耳猕猴、独角兕大王
--   SR  18 ：文殊、普贤、弥勒、地藏、王母、太白金星、赤脚大仙、巨灵神、
--            东海龙王、金角、银角、黄风怪、黑熊精、黄袍怪、赛太岁、
--            百眼魔君、蝎子精、黄眉老佛
--   R   21 ：其余主要妖魔与神凡人杰
--
-- 经济参数对齐 0228 demo 池 / 0533 水浒池形状：单抽 25 券、十连 250、
-- 软保底 50 / 硬保底 65；合成/重复碎片按稀有度档给梯度（同 0533 量级）。
--
-- 幂等：系列/卡/池/奖池行全部 ON CONFLICT DO NOTHING；重跑不重复产出、不覆盖
-- 站长后续在面板上的数值调整（仅新系列首次落库时写默认值）。

-- 站点守卫：gacha_rarities 为空 = 本站点未启用抽卡（如百灵 ebook 站）。
-- 无种子时整段跳过，避免 gacha_cards.rarity 外键违反把 API 打崩循环。
-- 已启用抽卡的站点（有种子）行为不变，照常插入。
DO $gacha_guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM gacha_rarities) THEN
    RAISE NOTICE '0536 skipped: gacha_rarities empty (gacha not enabled)';
    RETURN;
  END IF;

-- ── 1) 系列词表 ──────────────────────────────────────────────────────────
INSERT INTO gacha_series (key, name, name_i18n, enabled, sort) VALUES
('xiyou-60', '西游·取经路',
 '{"zh-TW":"西遊·取經路","en":"Journey to the West: Pilgrimage","ja":"西遊・取経路"}'::jsonb,
 true, 3)
ON CONFLICT (key) DO NOTHING;

-- ── 2) 60 神魔卡牌（次序 1–60） ─────────────────────────────────────────
-- 列：key / 名号·称号 / i18n / 稀有度 / synth / dupe / lv_max / lv_cost / sort
INSERT INTO gacha_cards
    (key, name, name_i18n, rarity, series_kind, series_value,
     synth_shards, dupe_shards, lv_max, lv_cost_each, lv_gain, enabled, sort)
SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',
       (SELECT id FROM gacha_series WHERE key = 'xiyou-60'),
       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort
FROM (VALUES
  -- ══ LR（3）取经核心与至高 ══
  ('xiyou-001', '孙悟空 · 齐天大圣',
   '{"zh-TW":"孫悟空 · 齊天大聖","en":"Sun Wukong, Monkey King"}'::jsonb,
   'LR', 3200, 400, 10, 400, 1),
  ('xiyou-002', '唐三藏 · 玄奘法师',
   '{"zh-TW":"唐三藏 · 玄奘法師","en":"Tang Sanzang, Monk of the Law"}'::jsonb,
   'LR', 3200, 400, 10, 400, 2),
  ('xiyou-003', '如来佛祖 · 释迦牟尼',
   '{"zh-TW":"如來佛祖 · 釋迦牟尼","en":"Tathagata Buddha, Sakyamuni"}'::jsonb,
   'LR', 3200, 400, 10, 400, 3),

  -- ══ UR（6）护法师徒 + 关键神魔 ══
  ('xiyou-004', '猪八戒 · 天蓬元帅',
   '{"zh-TW":"豬八戒 · 天蓬元帥","en":"Zhu Bajie, Marshal Tianpeng"}'::jsonb,
   'UR', 1400, 160, 10, 120, 4),
  ('xiyou-005', '沙悟净 · 卷帘大将',
   '{"zh-TW":"沙悟淨 · 捲簾大將","en":"Sha Wujing, Curtain-Lifting General"}'::jsonb,
   'UR', 1400, 160, 10, 120, 5),
  ('xiyou-006', '白龙马 · 玉龙三太子',
   '{"zh-TW":"白龍馬 · 玉龍三太子","en":"White Dragon Horse, Third Prince"}'::jsonb,
   'UR', 1400, 160, 10, 120, 6),
  ('xiyou-007', '观音菩萨 · 南海观世音',
   '{"zh-TW":"觀音菩薩 · 南海觀世音","en":"Guanyin, Bodhisattva of Compassion"}'::jsonb,
   'UR', 1400, 160, 10, 120, 7),
  ('xiyou-008', '二郎神杨戬 · 昭惠灵显王',
   '{"zh-TW":"二郎神楊戩 · 昭惠靈顯王","en":"Erlang Shen, Divine Warrior"}'::jsonb,
   'UR', 1400, 160, 10, 120, 8),
  ('xiyou-009', '牛魔王 · 平天大圣',
   '{"zh-TW":"牛魔王 · 平天大聖","en":"Bull Demon King, Great Sage Who Pacifies Heaven"}'::jsonb,
   'UR', 1400, 160, 10, 120, 9),

  -- ══ SSR（12）道门佛门头部 + 一线妖魔 ══
  ('xiyou-010', '菩提祖师 · 须菩提',
   '{"zh-TW":"菩提祖師 · 須菩提","en":"Patriarch Subhuti"}'::jsonb,
   'SSR', 520, 60, 10, 40, 10),
  ('xiyou-011', '太上老君 · 道德天尊',
   '{"zh-TW":"太上老君 · 道德天尊","en":"Taishang Laojun, Lord of Dao"}'::jsonb,
   'SSR', 520, 60, 10, 40, 11),
  ('xiyou-012', '玉皇大帝 · 昊天金阙',
   '{"zh-TW":"玉皇大帝 · 昊天金闕","en":"Jade Emperor, Lord of Heaven"}'::jsonb,
   'SSR', 520, 60, 10, 40, 12),
  ('xiyou-013', '哪吒三太子 · 莲花化身',
   '{"zh-TW":"哪吒三太子 · 蓮花化身","en":"Nezha, Third Lotus Prince"}'::jsonb,
   'SSR', 520, 60, 10, 40, 13),
  ('xiyou-014', '托塔天王李靖 · 毗沙门',
   '{"zh-TW":"托塔天王李靖 · 毗沙門","en":"Li Jing, Pagoda-Bearing King"}'::jsonb,
   'SSR', 520, 60, 10, 40, 14),
  ('xiyou-015', '镇元大仙 · 地仙之祖',
   '{"zh-TW":"鎮元大仙 · 地仙之祖","en":"Zhenyuan Daxian, Patriarch of Earth Immortals"}'::jsonb,
   'SSR', 520, 60, 10, 40, 15),
  ('xiyou-016', '红孩儿 · 圣婴大王',
   '{"zh-TW":"紅孩兒 · 聖嬰大王","en":"Red Boy, Sage Infant King"}'::jsonb,
   'SSR', 520, 60, 10, 40, 16),
  ('xiyou-017', '铁扇公主 · 罗刹女',
   '{"zh-TW":"鐵扇公主 · 羅剎女","en":"Princess Iron Fan, Rakshasi"}'::jsonb,
   'SSR', 520, 60, 10, 40, 17),
  ('xiyou-018', '白骨夫人 · 尸魔',
   '{"zh-TW":"白骨夫人 · 屍魔","en":"White Bone Demon, Lady Bone"}'::jsonb,
   'SSR', 520, 60, 10, 40, 18),
  ('xiyou-019', '大鹏金翅雕 · 云程万里',
   '{"zh-TW":"大鵬金翅雕 · 雲程萬里","en":"Golden-Winged Great Roc"}'::jsonb,
   'SSR', 520, 60, 10, 40, 19),
  ('xiyou-020', '六耳猕猴 · 假悟空',
   '{"zh-TW":"六耳獼猴 · 假悟空","en":"Six-Eared Macaque"}'::jsonb,
   'SSR', 520, 60, 10, 40, 20),
  ('xiyou-021', '独角兕大王 · 青牛精',
   '{"zh-TW":"獨角兕大王 · 青牛精","en":"Single-Horned Rhino King, Azure Bull"}'::jsonb,
   'SSR', 520, 60, 10, 40, 21),

  -- ══ SR（18）佛门菩萨 · 天庭神将 · 中段妖魔 ══
  ('xiyou-022', '文殊菩萨 · 青狮坐骑',
   '{"zh-TW":"文殊菩薩 · 青獅坐騎","en":"Manjushri Bodhisattva"}'::jsonb,
   'SR', 180, 20, 6, 22, 22),
  ('xiyou-023', '普贤菩萨 · 白象坐骑',
   '{"zh-TW":"普賢菩薩 · 白象坐騎","en":"Samantabhadra Bodhisattva"}'::jsonb,
   'SR', 180, 20, 6, 22, 23),
  ('xiyou-024', '弥勒佛 · 笑口未来',
   '{"zh-TW":"彌勒佛 · 笑口未來","en":"Maitreya Buddha, Future Buddha"}'::jsonb,
   'SR', 180, 20, 6, 22, 24),
  ('xiyou-025', '地藏王菩萨 · 幽冥教主',
   '{"zh-TW":"地藏王菩薩 · 幽冥教主","en":"Ksitigarbha Bodhisattva"}'::jsonb,
   'SR', 180, 20, 6, 22, 25),
  ('xiyou-026', '王母娘娘 · 瑶池金母',
   '{"zh-TW":"王母娘娘 · 瑤池金母","en":"Queen Mother of the West"}'::jsonb,
   'SR', 180, 20, 6, 22, 26),
  ('xiyou-027', '太白金星 · 招安使者',
   '{"zh-TW":"太白金星 · 招安使者","en":"Great White Planet, Herald"}'::jsonb,
   'SR', 180, 20, 6, 22, 27),
  ('xiyou-028', '赤脚大仙 · 瑶池散仙',
   '{"zh-TW":"赤脚大仙 · 瑤池散仙","en":"Barefoot Immortal"}'::jsonb,
   'SR', 180, 20, 6, 22, 28),
  ('xiyou-029', '巨灵神 · 开路天将',
   '{"zh-TW":"巨靈神 · 開路天將","en":"Giant Spirit God"}'::jsonb,
   'SR', 180, 20, 6, 22, 29),
  ('xiyou-030', '东海龙王敖广 · 四海龙首',
   '{"zh-TW":"東海龍王敖廣 · 四海龍首","en":"Dragon King Ao Guang of the East Sea"}'::jsonb,
   'SR', 180, 20, 6, 22, 30),
  ('xiyou-031', '金角大王 · 莲花洞',
   '{"zh-TW":"金角大王 · 蓮花洞","en":"Golden Horn King"}'::jsonb,
   'SR', 180, 20, 6, 22, 31),
  ('xiyou-032', '银角大王 · 莲花洞',
   '{"zh-TW":"銀角大王 · 蓮花洞","en":"Silver Horn King"}'::jsonb,
   'SR', 180, 20, 6, 22, 32),
  ('xiyou-033', '黄风怪 · 黄风大圣',
   '{"zh-TW":"黃風怪 · 黃風大聖","en":"Yellow Wind Demon"}'::jsonb,
   'SR', 180, 20, 6, 22, 33),
  ('xiyou-034', '黑熊精 · 黑风大王',
   '{"zh-TW":"黑熊精 · 黑風大王","en":"Black Bear Demon"}'::jsonb,
   'SR', 180, 20, 6, 22, 34),
  ('xiyou-035', '黄袍怪 · 奎木狼',
   '{"zh-TW":"黃袍怪 · 奎木狼","en":"Yellow Robe Demon, Kui Wood Wolf"}'::jsonb,
   'SR', 180, 20, 6, 22, 35),
  ('xiyou-036', '赛太岁 · 金毛犼',
   '{"zh-TW":"賽太歲 · 金毛犼","en":"Sai Tai Sui, Golden-Furred Hou"}'::jsonb,
   'SR', 180, 20, 6, 22, 36),
  ('xiyou-037', '百眼魔君 · 多目怪',
   '{"zh-TW":"百眼魔君 · 多目怪","en":"Hundred-Eyed Demon Lord"}'::jsonb,
   'SR', 180, 20, 6, 22, 37),
  ('xiyou-038', '蝎子精 · 琵琶洞',
   '{"zh-TW":"蠍子精 · 琵琶洞","en":"Scorpion Demoness"}'::jsonb,
   'SR', 180, 20, 6, 22, 38),
  ('xiyou-039', '黄眉老佛 · 小雷音',
   '{"zh-TW":"黃眉老佛 · 小雷音","en":"Yellow Brow Buddha of Lesser Thunderclap"}'::jsonb,
   'SR', 180, 20, 6, 22, 39),

  -- ══ R（21）其余妖魔与神凡人杰 ══
  ('xiyou-040', '灵感大王 · 通天河金鱼',
   '{"zh-TW":"靈感大王 · 通天河金魚","en":"Inspiration King, Goldfish of Tongtian River"}'::jsonb,
   'R', 60, 8, 5, 12, 40),
  ('xiyou-041', '青毛狮子怪 · 狮驼岭',
   '{"zh-TW":"青毛獅子怪 · 獅駝嶺","en":"Azure Lion of Lion Camel Ridge"}'::jsonb,
   'R', 60, 8, 5, 12, 41),
  ('xiyou-042', '黄牙老象 · 狮驼岭',
   '{"zh-TW":"黃牙老象 · 獅駝嶺","en":"Yellow-Tusked Elephant"}'::jsonb,
   'R', 60, 8, 5, 12, 42),
  ('xiyou-043', '白鹿精 · 比丘国国丈',
   '{"zh-TW":"白鹿精 · 比丘國國丈","en":"White Deer Spirit, Minister of Biqiu"}'::jsonb,
   'R', 60, 8, 5, 12, 43),
  ('xiyou-044', '金鼻白毛老鼠精 · 半截观音',
   '{"zh-TW":"金鼻白毛老鼠精 · 半截觀音","en":"Golden-Nosed White Mouse Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 44),
  ('xiyou-045', '杏仙 · 木仙庵',
   '{"zh-TW":"杏仙 · 木仙庵","en":"Apricot Immortal"}'::jsonb,
   'R', 60, 8, 5, 12, 45),
  ('xiyou-046', '红鳞大蟒 · 七绝山',
   '{"zh-TW":"紅鱗大蟒 · 七絕山","en":"Red-Scaled Python"}'::jsonb,
   'R', 60, 8, 5, 12, 46),
  ('xiyou-047', '蜘蛛精 · 盘丝洞',
   '{"zh-TW":"蜘蛛精 · 盤絲洞","en":"Spider Spirit of Silk Cave"}'::jsonb,
   'R', 60, 8, 5, 12, 47),
  ('xiyou-048', '比丘国狐狸精 · 美后',
   '{"zh-TW":"比丘國狐狸精 · 美后","en":"Fox Spirit Queen of Biqiu"}'::jsonb,
   'R', 60, 8, 5, 12, 48),
  ('xiyou-049', '狮猁怪 · 乌鸡国',
   '{"zh-TW":"獅猁怪 · 烏雞國","en":"Lion-Lynx Demon of Wuji"}'::jsonb,
   'R', 60, 8, 5, 12, 49),
  ('xiyou-050', '九尾狐狸 · 压龙洞',
   '{"zh-TW":"九尾狐狸 · 壓龍洞","en":"Nine-Tailed Fox"}'::jsonb,
   'R', 60, 8, 5, 12, 50),
  ('xiyou-051', '唐太宗李世民 · 大唐天子',
   '{"zh-TW":"唐太宗李世民 · 大唐天子","en":"Emperor Taizong of Tang"}'::jsonb,
   'R', 60, 8, 5, 12, 51),
  ('xiyou-052', '女儿国国王 · 西梁女帝',
   '{"zh-TW":"女兒國國王 · 西梁女帝","en":"Queen of the Women''s Kingdom"}'::jsonb,
   'R', 60, 8, 5, 12, 52),
  ('xiyou-053', '嫦娥 · 霓裳仙子',
   '{"zh-TW":"嫦娥 · 霓裳仙子","en":"Chang''e, Moon Goddess"}'::jsonb,
   'R', 60, 8, 5, 12, 53),
  ('xiyou-054', '哮天犬 · 二郎细犬',
   '{"zh-TW":"哮天犬 · 二郎細犬","en":"Xiaotian Hound"}'::jsonb,
   'R', 60, 8, 5, 12, 54),
  ('xiyou-055', '土地公 · 福德正神',
   '{"zh-TW":"土地公 · 福德正神","en":"Earth God, Lord of the Soil"}'::jsonb,
   'R', 60, 8, 5, 12, 55),
  ('xiyou-056', '西海龙王敖闰 · 玉龙之父',
   '{"zh-TW":"西海龍王敖閏 · 玉龍之父","en":"Dragon King Ao Run of the West Sea"}'::jsonb,
   'R', 60, 8, 5, 12, 56),
  ('xiyou-057', '骊山老母 · 无极圣母',
   '{"zh-TW":"驪山老母 · 無極聖母","en":"Lishan Laomu, Holy Mother"}'::jsonb,
   'R', 60, 8, 5, 12, 57),
  ('xiyou-058', '毗蓝婆菩萨 · 昴日之母',
   '{"zh-TW":"毗藍婆菩薩 · 昴日之母","en":"Pilanpo Bodhisattva"}'::jsonb,
   'R', 60, 8, 5, 12, 58),
  ('xiyou-059', '昴日星官 · 大公鸡',
   '{"zh-TW":"昴日星官 · 大公雞","en":"Star Lord Mao Ri, Divine Rooster"}'::jsonb,
   'R', 60, 8, 5, 12, 59),
  ('xiyou-060', '泾河龙王 · 八河都总管',
   '{"zh-TW":"涇河龍王 · 八河都總管","en":"Dragon King of Jing River"}'::jsonb,
   'R', 60, 8, 5, 12, 60)
) AS v(key, name, name_i18n, rarity, synth, dupe, lv_max, lv_cost, sort)
ON CONFLICT (key) DO NOTHING;

-- ── 3) 专属卡池 ─────────────────────────────────────────────────────────
-- 新系列独立限定池（kind=limited）；保底参数与 demo / 水浒池同形状。
INSERT INTO gacha_banners
    (key, name, kind, ticket_cost, ten_cost, daily_free,
     pity_soft, pity_hard, pity_ramp, pity_inherit, pity_reset,
     guarantee_up, up_ratio, enabled)
VALUES
('xiyou-banner', '西游·取经路 限定池', 'limited', 25, 250, 0,
 50, 65, 5.000, true, true, false, 1, true)
ON CONFLICT (key) DO NOTHING;

-- ── 4) 奖池行：档位逐卡展开（每将一行，档内均分档位权重） ────────────────
-- 权重形状与 0228 demo / 0533 水浒池逐位同源：R 50 / SR 22 / SSR 2 /
-- UR 0.4 / LR 0.1，安慰档 miss 10、碎片档 shard 12。每张占一行、card_id
-- 必填；档位权重按档内张数均分并取 3 位小数（numeric(8,3) 精度上限）。
DELETE FROM gacha_pool_rows
WHERE banner_id = (SELECT id FROM gacha_banners WHERE key = 'xiyou-banner');

INSERT INTO gacha_pool_rows
    (banner_id, output_type, rarity, card_id, weight, prize_value,
     shards, sort)
SELECT b.id, 'card', c.rarity, c.id,
       round(t.weight / n.n, 3), t.prize, 0, c.sort
FROM gacha_banners b
JOIN gacha_cards c
  ON c.series_kind = 'gacha_series'
 AND c.series_value = (SELECT id FROM gacha_series WHERE key = 'xiyou-60')
JOIN (VALUES
  ('R',   50.0::numeric,    8.0::numeric),
  ('SR',  22.0,  20.0),
  ('SSR',  2.0, 200.0),
  ('UR',   0.4, 800.0),
  ('LR',   0.1, 3000.0)
) AS t(rarity, weight, prize) ON t.rarity = c.rarity
JOIN (SELECT rarity, count(*)::numeric AS n
      FROM gacha_cards
      WHERE series_kind = 'gacha_series'
        AND series_value = (SELECT id FROM gacha_series
                            WHERE key = 'xiyou-60')
      GROUP BY rarity) n ON n.rarity = c.rarity
WHERE b.key = 'xiyou-banner';

INSERT INTO gacha_pool_rows
    (banner_id, output_type, rarity, card_id, weight, prize_value,
     shards, sort)
SELECT b.id, v.output_type, NULL, NULL, v.weight, v.prize, v.shards, v.sort
FROM gacha_banners b,
(VALUES
  ('miss',  10.0, 0.0,  0, 1),
  ('shard', 12.0, 0.0, 15, 2)
) AS v(output_type, weight, prize, shards, sort)
WHERE b.key = 'xiyou-banner';

END $gacha_guard$;
