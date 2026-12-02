-- 0538_xiyou_108.sql — 西游·取经路 扩编：60 → 108 神魔卡牌 + 奖池重算
--
-- 在 0536 既有 60 张基础上新增 48 张（xiyou-061 … xiyou-108），
-- 分层对齐水浒 0533：LR3 / UR6 / SSR12 / SR30 / R57 = 108。
-- 新增仅 SR 12、R 36；LR/UR/SSR 头部三档沿用 0536 不动。
-- 奖池按系列当前全量（108 张）重算档内均分，覆盖 0536 按 60 张
-- 算出的旧权重；安慰档 miss 10、shard 12 不变。
-- 幂等：新卡 ON CONFLICT DO NOTHING；奖池行先 DELETE 再重建。

-- 站点守卫：gacha_rarities 为空 = 本站点未启用抽卡（如百灵 ebook 站）。
-- 无种子时整段跳过，避免 gacha_cards.rarity 外键违反把 API 打崩循环。
-- 已启用抽卡的站点（有种子）行为不变，照常插入。
DO $gacha_guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM gacha_rarities) THEN
    RAISE NOTICE '0538 skipped: gacha_rarities empty (gacha not enabled)';
    RETURN;
  END IF;

-- ── 1) 新增 48 张卡牌 ─────────────────────────────────────────
INSERT INTO gacha_cards
    (key, name, name_i18n, rarity, series_kind, series_value,
     synth_shards, dupe_shards, lv_max, lv_cost_each, lv_gain, enabled, sort)
SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',
       (SELECT id FROM gacha_series WHERE key = 'xiyou-60'),
       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort
FROM (VALUES
  ('xiyou-061', '燃灯古佛 · 过去七佛',
   '{"zh-TW":"燃燈古佛 · 過去七佛","en":"Dipankara Buddha, Past Buddha"}'::jsonb,
   'SR', 180, 20, 6, 22, 61),
  ('xiyou-062', '灵吉菩萨 · 定风宝珠',
   '{"zh-TW":"靈吉菩薩 · 定風寶珠","en":"Lingji Bodhisattva, Wind-Taming Pearl"}'::jsonb,
   'SR', 180, 20, 6, 22, 62),
  ('xiyou-063', '降龙罗汉 · 迦叶尊者',
   '{"zh-TW":"降龍羅漢 · 迦葉尊者","en":"Dragon-Subduing Arhat"}'::jsonb,
   'SR', 180, 20, 6, 22, 63),
  ('xiyou-064', '伏虎罗汉 · 弥勒座前',
   '{"zh-TW":"伏虎羅漢 · 彌勒座前","en":"Tiger-Subduing Arhat"}'::jsonb,
   'SR', 180, 20, 6, 22, 64),
  ('xiyou-065', '持国天王 · 东方护世',
   '{"zh-TW":"持國天王 · 東方護世","en":"Dhritarashtra, Guardian King East"}'::jsonb,
   'SR', 180, 20, 6, 22, 65),
  ('xiyou-066', '增长天王 · 南方护世',
   '{"zh-TW":"增長天王 · 南方護世","en":"Virudhaka, Guardian King South"}'::jsonb,
   'SR', 180, 20, 6, 22, 66),
  ('xiyou-067', '广目天王 · 西方护世',
   '{"zh-TW":"廣目天王 · 西方護世","en":"Virupaksha, Guardian King West"}'::jsonb,
   'SR', 180, 20, 6, 22, 67),
  ('xiyou-068', '多闻天王 · 北方护世',
   '{"zh-TW":"多聞天王 · 北方護世","en":"Vaishravana, Guardian King North"}'::jsonb,
   'SR', 180, 20, 6, 22, 68),
  ('xiyou-069', '阎罗王 · 幽冥十殿之首',
   '{"zh-TW":"閻羅王 · 幽冥十殿之首","en":"King Yama, Lord of the Dead"}'::jsonb,
   'SR', 180, 20, 6, 22, 69),
  ('xiyou-070', '九灵元圣 · 竹节九头狮',
   '{"zh-TW":"九靈元聖 · 竹節九頭獅","en":"Nine-Headed Lion Sage"}'::jsonb,
   'SR', 180, 20, 6, 22, 70),
  ('xiyou-071', '九头虫 · 碧波潭驸马',
   '{"zh-TW":"九頭蟲 · 碧波潭駙馬","en":"Nine-Headed Wyrm, Pool Consort"}'::jsonb,
   'SR', 180, 20, 6, 22, 71),
  ('xiyou-072', '玉兔精 · 天竺月宫',
   '{"zh-TW":"玉兔精 · 天竺月宮","en":"Jade Rabbit Spirit of Tianzhu"}'::jsonb,
   'SR', 180, 20, 6, 22, 72),
  ('xiyou-073', '虎力大仙 · 车迟国',
   '{"zh-TW":"虎力大仙 · 車遲國","en":"Tiger Power Immortal of Chechi"}'::jsonb,
   'R', 60, 8, 5, 12, 73),
  ('xiyou-074', '鹿力大仙 · 车迟国',
   '{"zh-TW":"鹿力大仙 · 車遲國","en":"Deer Power Immortal of Chechi"}'::jsonb,
   'R', 60, 8, 5, 12, 74),
  ('xiyou-075', '羊力大仙 · 车迟国',
   '{"zh-TW":"羊力大仙 · 車遲國","en":"Goat Power Immortal of Chechi"}'::jsonb,
   'R', 60, 8, 5, 12, 75),
  ('xiyou-076', '辟寒大王 · 金平府犀牛',
   '{"zh-TW":"辟寒大王 · 金平府犀牛","en":"Cold-Subduing Rhino King"}'::jsonb,
   'R', 60, 8, 5, 12, 76),
  ('xiyou-077', '辟暑大王 · 金平府犀牛',
   '{"zh-TW":"辟暑大王 · 金平府犀牛","en":"Heat-Subduing Rhino King"}'::jsonb,
   'R', 60, 8, 5, 12, 77),
  ('xiyou-078', '辟尘大王 · 金平府犀牛',
   '{"zh-TW":"辟塵大王 · 金平府犀牛","en":"Dust-Subduing Rhino King"}'::jsonb,
   'R', 60, 8, 5, 12, 78),
  ('xiyou-079', '南山大王 · 艾叶花皮豹',
   '{"zh-TW":"南山大王 · 艾葉花皮豹","en":"South Mountain Leopard King"}'::jsonb,
   'R', 60, 8, 5, 12, 79),
  ('xiyou-080', '如意真仙 · 解阳落胎泉',
   '{"zh-TW":"如意真仙 · 解陽落胎泉","en":"Ruyi Immortal of the Birth-Reduction Spring"}'::jsonb,
   'R', 60, 8, 5, 12, 80),
  ('xiyou-081', '玉面狐狸 · 积雷山',
   '{"zh-TW":"玉面狐狸 · 積雷山","en":"Jade-Faced Fox of Jilei Mountain"}'::jsonb,
   'R', 60, 8, 5, 12, 81),
  ('xiyou-082', '万圣龙王 · 碧波潭',
   '{"zh-TW":"萬聖龍王 · 碧波潭","en":"Dragon King of Waves, Bibo Pool"}'::jsonb,
   'R', 60, 8, 5, 12, 82),
  ('xiyou-083', '万圣公主 · 碧波潭',
   '{"zh-TW":"萬聖公主 · 碧波潭","en":"Princess of Waves, Bibo Pool"}'::jsonb,
   'R', 60, 8, 5, 12, 83),
  ('xiyou-084', '通天河老鼋 · 驮经灵龟',
   '{"zh-TW":"通天河老黿 · 馱經靈龜","en":"Old Turtle of Tongtian River"}'::jsonb,
   'R', 60, 8, 5, 12, 84),
  ('xiyou-085', '金池长老 · 观音院贪僧',
   '{"zh-TW":"金池長老 · 觀音院貪僧","en":"Abbot Jinchi, Greedy Monk"}'::jsonb,
   'R', 60, 8, 5, 12, 85),
  ('xiyou-086', '凌虚子 · 黑风山苍狼',
   '{"zh-TW":"凌虛子 · 黑風山蒼狼","en":"Lingxuzi, Grey Wolf Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 86),
  ('xiyou-087', '白衣秀士 · 黑风山白花蛇',
   '{"zh-TW":"白衣秀士 · 黑風山白花蛇","en":"White-Clad Scholar, Snake Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 87),
  ('xiyou-088', '十八公 · 荆棘岭松精',
   '{"zh-TW":"十八公 · 荊棘嶺松精","en":"Elder Eighteen, Pine Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 88),
  ('xiyou-089', '孤直公 · 荆棘岭柏精',
   '{"zh-TW":"孤直公 · 荊棘嶺柏精","en":"Guzhi Gong, Cypress Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 89),
  ('xiyou-090', '凌空子 · 荆棘岭桧精',
   '{"zh-TW":"凌空子 · 荊棘嶺檜精","en":"Lingkongzi, Cypress Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 90),
  ('xiyou-091', '拂云叟 · 荆棘岭竹精',
   '{"zh-TW":"拂雲叟 · 荊棘嶺竹精","en":"Fuyun Sou, Bamboo Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 91),
  ('xiyou-092', '虎先锋 · 黄风岭',
   '{"zh-TW":"虎先鋒 · 黃風嶺","en":"Tiger Vanguard of Yellow Wind Ridge"}'::jsonb,
   'R', 60, 8, 5, 12, 92),
  ('xiyou-093', '奔波儿灞 · 碧波潭鲇鱼',
   '{"zh-TW":"奔波兒灞 · 碧波潭鯰魚","en":"Benbo Erba, Catfish Demon"}'::jsonb,
   'R', 60, 8, 5, 12, 93),
  ('xiyou-094', '灞波儿奔 · 碧波潭黑鱼',
   '{"zh-TW":"灞波兒奔 · 碧波潭黑魚","en":"Bobo Erben, Black Fish Demon"}'::jsonb,
   'R', 60, 8, 5, 12, 94),
  ('xiyou-095', '金圣宫娘娘 · 朱紫国',
   '{"zh-TW":"金聖宮娘娘 · 朱紫國","en":"Queen Jinsheng of Ziqi"}'::jsonb,
   'R', 60, 8, 5, 12, 95),
  ('xiyou-096', '金吒 · 文殊前部',
   '{"zh-TW":"金吒 · 文殊前部","en":"Jinzha, Celestial Ladder"}'::jsonb,
   'R', 60, 8, 5, 12, 96),
  ('xiyou-097', '木吒 · 惠岸行者',
   '{"zh-TW":"木吒 · 惠岸行者","en":"Muzha, Hui''an Walker"}'::jsonb,
   'R', 60, 8, 5, 12, 97),
  ('xiyou-098', '南海龙王敖钦',
   '{"zh-TW":"南海龍王敖欽","en":"Dragon King Ao Qin of the South Sea"}'::jsonb,
   'R', 60, 8, 5, 12, 98),
  ('xiyou-099', '北海龙王敖顺',
   '{"zh-TW":"北海龍王敖順","en":"Dragon King Ao Shun of the North Sea"}'::jsonb,
   'R', 60, 8, 5, 12, 99),
  ('xiyou-100', '崔判官 · 地府掌案',
   '{"zh-TW":"崔判官 · 地府掌案","en":"Judge Cui of the Underworld"}'::jsonb,
   'R', 60, 8, 5, 12, 100),
  ('xiyou-101', '乌巢禅师 · 浮屠授经',
   '{"zh-TW":"烏巢禪師 · 浮屠授經","en":"Crow''s Nest Patriarch, Sutra Giver"}'::jsonb,
   'R', 60, 8, 5, 12, 101),
  ('xiyou-102', '太乙救苦天尊 · 东极青华',
   '{"zh-TW":"太乙救苦天尊 · 東極青華","en":"Taiji Saviour Heavenly Lord"}'::jsonb,
   'R', 60, 8, 5, 12, 102),
  ('xiyou-103', '清风 · 五庄观仙童',
   '{"zh-TW":"清風 · 五莊觀仙童","en":"Qingfeng, Wuzhuang Page"}'::jsonb,
   'R', 60, 8, 5, 12, 103),
  ('xiyou-104', '明月 · 五庄观仙童',
   '{"zh-TW":"明月 · 五莊觀仙童","en":"Mingyue, Wuzhuang Page"}'::jsonb,
   'R', 60, 8, 5, 12, 104),
  ('xiyou-105', '魏征 · 梦斩泾河龙',
   '{"zh-TW":"魏徵 · 夢斬涇河龍","en":"Wei Zheng, Dream-Slayer of the Dragon"}'::jsonb,
   'R', 60, 8, 5, 12, 105),
  ('xiyou-106', '刘伯钦 · 双叉岭太保',
   '{"zh-TW":"劉伯欽 · 雙叉嶺太保","en":"Liu Boqin, Escort Hunter"}'::jsonb,
   'R', 60, 8, 5, 12, 106),
  ('xiyou-107', '寇员外 · 铜台府斋僧',
   '{"zh-TW":"寇員外 · 銅台府齋僧","en":"Lord Kou, Almsgiver of Tongtai"}'::jsonb,
   'R', 60, 8, 5, 12, 107),
  ('xiyou-108', '高翠兰 · 高老庄',
   '{"zh-TW":"高翠蘭 · 高老庄","en":"Gao Cuilan of Gao Village"}'::jsonb,
   'R', 60, 8, 5, 12, 108)

) AS v(key, name, name_i18n, rarity, synth, dupe, lv_max, lv_cost, sort)
ON CONFLICT (key) DO NOTHING;

-- ── 2) 奖池重算：按系列全量 108 张档内均分 ────────────────────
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
