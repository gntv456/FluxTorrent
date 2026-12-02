-- 0538_xiyou_extend.sql — 西游·取经路 扩展种子：60 → 108（补 SR12 + R36）
--
-- 分层对齐 0533 水浒 108：LR3 / UR6 / SSR12 / SR30 / R57。
-- 新增卡 xiyou-061 … xiyou-108，art_asset 留空，原画到位后由 0539 回填。
-- 奖池行按系列成员重建（档位均分），与 0536 同构；幂等 ON CONFLICT DO NOTHING。

-- 站点守卫：gacha_rarities 为空 = 本站点未启用抽卡（如百灵 ebook 站）。
-- 无种子时整段跳过，避免 gacha_cards.rarity 外键违反把 API 打崩循环。
-- 已启用抽卡的站点（有种子）行为不变，照常插入。
DO $gacha_guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM gacha_rarities) THEN
    RAISE NOTICE '0539 skipped: gacha_rarities empty (gacha not enabled)';
    RETURN;
  END IF;

-- ── 1) 扩展 48 张卡牌 ──────────────────────────────────────────────
INSERT INTO gacha_cards
    (key, name, name_i18n, rarity, series_kind, series_value,
     synth_shards, dupe_shards, lv_max, lv_cost_each, lv_gain, enabled, sort)
SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',
       (SELECT id FROM gacha_series WHERE key = 'xiyou-60'),
       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort
FROM (VALUES
  ('xiyou-061', '九灵元圣 · 九头狮子', '{"zh-TW": "九靈元聖 · 九頭獅子", "en": "Nine-Headed Lion Sage, King of Spirits"}'::jsonb,
   'SR', 180, 20, 6, 22, 61),
  ('xiyou-062', '九头虫 · 碧波潭驸马', '{"zh-TW": "九頭蟲 · 碧波潭駙馬", "en": "Nine-Headed Worm, Consort of Blue Wave Lake"}'::jsonb,
   'SR', 180, 20, 6, 22, 62),
  ('xiyou-063', '黄狮精 · 竹节山', '{"zh-TW": "黃獅精 · 竹節山", "en": "Yellow Lion Demon of Bamboo Joint Mountain"}'::jsonb,
   'SR', 180, 20, 6, 22, 63),
  ('xiyou-064', '玉面狐狸 · 积雷山', '{"zh-TW": "玉面狐狸 · 積雷山", "en": "Jade-Faced Fox of Thunder Peak Mountain"}'::jsonb,
   'SR', 180, 20, 6, 22, 64),
  ('xiyou-065', '虎力大仙 · 车迟国师', '{"zh-TW": "虎力大仙 · 車遲國師", "en": "Tiger Power Immortal, Master of Chechi"}'::jsonb,
   'SR', 180, 20, 6, 22, 65),
  ('xiyou-066', '鹿力大仙 · 车迟国师', '{"zh-TW": "鹿力大仙 · 車遲國師", "en": "Deer Power Immortal, Master of Chechi"}'::jsonb,
   'SR', 180, 20, 6, 22, 66),
  ('xiyou-067', '羊力大仙 · 车迟国师', '{"zh-TW": "羊力大仙 · 車遲國師", "en": "Goat Power Immortal, Master of Chechi"}'::jsonb,
   'SR', 180, 20, 6, 22, 67),
  ('xiyou-068', '辟寒大王 · 金平府犀精', '{"zh-TW": "辟寒大王 · 金平府犀精", "en": "Cold-Averting King, Rhinoceros Demon"}'::jsonb,
   'SR', 180, 20, 6, 22, 68),
  ('xiyou-069', '辟暑大王 · 金平府犀精', '{"zh-TW": "辟暑大王 · 金平府犀精", "en": "Heat-Averting King, Rhinoceros Demon"}'::jsonb,
   'SR', 180, 20, 6, 22, 69),
  ('xiyou-070', '辟尘大王 · 金平府犀精', '{"zh-TW": "辟塵大王 · 金平府犀精", "en": "Dust-Averting King, Rhinoceros Demon"}'::jsonb,
   'SR', 180, 20, 6, 22, 70),
  ('xiyou-071', '灵吉菩萨 · 定风飞龙', '{"zh-TW": "靈吉菩薩 · 定風飛龍", "en": "Lingji Bodhisattva, Wind-Subduing Dragon"}'::jsonb,
   'SR', 180, 20, 6, 22, 71),
  ('xiyou-072', '太乙救苦天尊 · 东极青华', '{"zh-TW": "太乙救苦天尊 · 東極青華", "en": "Taiyi Saviour Heavenly Lord"}'::jsonb,
   'SR', 180, 20, 6, 22, 72),
  ('xiyou-073', '万圣龙王 · 碧波潭', '{"zh-TW": "萬聖龍王 · 碧波潭", "en": "Holy Dragon King of Blue Wave Lake"}'::jsonb,
   'R', 60, 8, 5, 12, 73),
  ('xiyou-074', '万圣公主 · 碧波潭', '{"zh-TW": "萬聖公主 · 碧波潭", "en": "Princess of Blue Wave Lake"}'::jsonb,
   'R', 60, 8, 5, 12, 74),
  ('xiyou-075', '通天河老鼋 · 灵龟', '{"zh-TW": "通天河老黿 · 靈龜", "en": "Old Turtle of Tongtian River"}'::jsonb,
   'R', 60, 8, 5, 12, 75),
  ('xiyou-076', '袁守诚 · 长安神算', '{"zh-TW": "袁守誠 · 長安神算", "en": "Yuan Shoucheng, Diviner of Chang''an"}'::jsonb,
   'R', 60, 8, 5, 12, 76),
  ('xiyou-077', '乌巢禅师 · 浮屠山', '{"zh-TW": "烏巢禪師 · 浮屠山", "en": "Nest Priest of Buddha Peak Mountain"}'::jsonb,
   'R', 60, 8, 5, 12, 77),
  ('xiyou-078', '四大天王 · 护教天门', '{"zh-TW": "四大天王 · 護教天門", "en": "Four Heavenly Kings of the Gate"}'::jsonb,
   'R', 60, 8, 5, 12, 78),
  ('xiyou-079', '崔判官 · 幽冥掌籍', '{"zh-TW": "崔判官 · 幽冥掌籍", "en": "Judge Cui, Registrar of the Underworld"}'::jsonb,
   'R', 60, 8, 5, 12, 79),
  ('xiyou-080', '十殿阎罗 · 幽冥地府', '{"zh-TW": "十殿閻羅 · 幽冥地府", "en": "Ten Kings of the Underworld"}'::jsonb,
   'R', 60, 8, 5, 12, 80),
  ('xiyou-081', '陈光蕊 · 唐僧之父', '{"zh-TW": "陳光蕊 · 唐僧之父", "en": "Chen Guangrui, Father of Sanzang"}'::jsonb,
   'R', 60, 8, 5, 12, 81),
  ('xiyou-082', '殷温娇 · 唐僧之母', '{"zh-TW": "殷溫嬌 · 唐僧之母", "en": "Yin Wenjiao, Mother of Sanzang"}'::jsonb,
   'R', 60, 8, 5, 12, 82),
  ('xiyou-083', '奔波儿灞 · 碧波潭鲇精', '{"zh-TW": "奔波兒灞 · 碧波潭鯰精", "en": "Benbo Erba, Catfish Demon"}'::jsonb,
   'R', 60, 8, 5, 12, 83),
  ('xiyou-084', '灞波儿奔 · 碧波潭黑鱼精', '{"zh-TW": "灞波兒奔 · 碧波潭黑魚精", "en": "Bobo Erben, Black Fish Demon"}'::jsonb,
   'R', 60, 8, 5, 12, 84),
  ('xiyou-085', '精细鬼 · 莲花洞小妖', '{"zh-TW": "精細鬼 · 蓮花洞小妖", "en": "Subtle Ghost, Little Demon of Lotus Cave"}'::jsonb,
   'R', 60, 8, 5, 12, 85),
  ('xiyou-086', '伶俐虫 · 莲花洞小妖', '{"zh-TW": "伶俐蟲 · 蓮花洞小妖", "en": "Clever Worm, Little Demon of Lotus Cave"}'::jsonb,
   'R', 60, 8, 5, 12, 86),
  ('xiyou-087', '小钻风 · 狮驼岭巡山', '{"zh-TW": "小鑽風 · 獅駝嶺巡山", "en": "Little Wind-Piercer, Lion Camel Scout"}'::jsonb,
   'R', 60, 8, 5, 12, 87),
  ('xiyou-088', '虎先锋 · 黄风岭', '{"zh-TW": "虎先鋒 · 黃風嶺", "en": "Tiger Vanguard of Yellow Wind Ridge"}'::jsonb,
   'R', 60, 8, 5, 12, 88),
  ('xiyou-089', '白衣秀士 · 黑风山蛇精', '{"zh-TW": "白衣秀士 · 黑風山蛇精", "en": "White-Clad Scholar, Snake Demon of Black Wind"}'::jsonb,
   'R', 60, 8, 5, 12, 89),
  ('xiyou-090', '凌虚子 · 黑风山狼精', '{"zh-TW": "凌虛子 · 黑風山狼精", "en": "Master Lingxu, Wolf Demon of Black Wind"}'::jsonb,
   'R', 60, 8, 5, 12, 90),
  ('xiyou-091', '如意真仙 · 解阳山', '{"zh-TW": "如意真仙 · 解陽山", "en": "Ruyi True Immortal of Jieyang Mountain"}'::jsonb,
   'R', 60, 8, 5, 12, 91),
  ('xiyou-092', '玉兔精 · 天竺国假公主', '{"zh-TW": "玉兔精 · 天竺國假公主", "en": "Jade Rabbit Spirit, False Princess of Tianzhu"}'::jsonb,
   'R', 60, 8, 5, 12, 92),
  ('xiyou-093', '太阴星君 · 月宫', '{"zh-TW": "太陰星君 · 月宮", "en": "Lunar Star Lord of the Moon Palace"}'::jsonb,
   'R', 60, 8, 5, 12, 93),
  ('xiyou-094', '天竺国真公主', '{"zh-TW": "天竺國真公主", "en": "True Princess of Tianzhu Kingdom"}'::jsonb,
   'R', 60, 8, 5, 12, 94),
  ('xiyou-095', '十八公 · 木仙庵松精', '{"zh-TW": "十八公 · 木仙庵松精", "en": "Elder Eighteen, Pine Spirit of Wood Hermitage"}'::jsonb,
   'R', 60, 8, 5, 12, 95),
  ('xiyou-096', '孤直公 · 木仙庵柏精', '{"zh-TW": "孤直公 · 木仙庵柏精", "en": "Lord Solitary Straight, Cypress Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 96),
  ('xiyou-097', '凌空子 · 木仙庵桧精', '{"zh-TW": "凌空子 · 木仙庵檜精", "en": "Master Lingkong, Juniper Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 97),
  ('xiyou-098', '拂云叟 · 木仙庵竹精', '{"zh-TW": "拂雲叟 · 木仙庵竹精", "en": "Old Man Cloud-Brush, Bamboo Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 98),
  ('xiyou-099', '赤身鬼 · 木仙庵枫精', '{"zh-TW": "赤身鬼 · 木仙庵楓精", "en": "Naked Red Ghost, Maple Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 99),
  ('xiyou-100', '陈澄 · 通天河老者', '{"zh-TW": "陳澄 · 通天河老者", "en": "Chen Cheng, Elder of Tongtian River"}'::jsonb,
   'R', 60, 8, 5, 12, 100),
  ('xiyou-101', '陈清 · 通天河老者', '{"zh-TW": "陳清 · 通天河老者", "en": "Chen Qing, Elder of Tongtian River"}'::jsonb,
   'R', 60, 8, 5, 12, 101),
  ('xiyou-102', '车迟国国王', '{"zh-TW": "車遲國國王", "en": "King of Chechi Kingdom"}'::jsonb,
   'R', 60, 8, 5, 12, 102),
  ('xiyou-103', '乌鸡国国王', '{"zh-TW": "烏雞國國王", "en": "King of Wuji Kingdom"}'::jsonb,
   'R', 60, 8, 5, 12, 103),
  ('xiyou-104', '比丘国国王', '{"zh-TW": "比丘國國王", "en": "King of Biqiu Kingdom"}'::jsonb,
   'R', 60, 8, 5, 12, 104),
  ('xiyou-105', '朱紫国国王', '{"zh-TW": "朱紫國國王", "en": "King of Zhuzi Kingdom"}'::jsonb,
   'R', 60, 8, 5, 12, 105),
  ('xiyou-106', '金圣宫娘娘 · 朱紫国', '{"zh-TW": "聖金宮娘娘 · 朱紫國", "en": "Lady Jinsheng, Consort of Zhuzi"}'::jsonb,
   'R', 60, 8, 5, 12, 106),
  ('xiyou-107', '值日功曹 · 护教天神', '{"zh-TW": "值日功曹 · 護教天神", "en": "Day-Value Officer, Guardian Deity"}'::jsonb,
   'R', 60, 8, 5, 12, 107),
  ('xiyou-108', '六丁六甲 · 护教神将', '{"zh-TW": "六丁六甲 · 護教神將", "en": "Six Ding and Six Jia Guardian Generals"}'::jsonb,
   'R', 60, 8, 5, 12, 108)
) AS v(key, name, name_i18n, rarity, synth, dupe, lv_max, lv_cost, sort)
ON CONFLICT (key) DO NOTHING;

-- ── 2) 重建 xiyou-banner 奖池行（按全系列 108 张档位均分） ──────────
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
