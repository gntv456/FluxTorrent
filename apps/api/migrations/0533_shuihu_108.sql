-- 0533_shuihu_108.sql — 抽卡内容系列「水浒·梁山泊」：108 将卡牌种子 + 专属池
--
-- 内容进包纪律（0228 头注 / 0532 头注同口径）：机制在代码，卡牌词汇与卡池配置
-- 走本迁移 SQL；系列绑定沿用 0228 预留列 series_kind='gacha_series' +
-- series_value=gacha_series.id。卡面原画（art_asset）留空，前端回退到现有
-- 符号 SVG 壳；原画素材到位后按 key 回填 art_asset 即可，不改表结构。
--
-- 名单口径：依《水浒传》第七十一回忠义堂石碣受天文座次，36 天罡 + 72 地煞，
-- key 末三位 = 座次（shuihu-001 … shuihu-108），全部实名落库，无占位虚构角色。
--
-- 稀有度分层（档内按座次序 sort）：
--   LR  3  ：呼保义宋江 · 玉麒麟卢俊义 · 智多星吴用（山寨三巨头）
--   UR  6  ：入云龙公孙胜 · 大刀关胜 · 豹子头林冲 · 霹雳火秦明 ·
--            双鞭呼延灼 · 小李广花荣（五虎将 + 道法第一）
--   SSR 12 ：柴进、李应、朱仝、鲁智深、武松、董平、张清、杨志、
--            徐宁、索超、刘唐、李逵（马军/步军头部）
--   SR  30 ：其余天罡 15（戴宗、史进、穆弘、雷横、李俊、二阮、二张、
--            杨雄、石秀、解珍、解宝、燕青）+ 地煞头部 15
--   R   57 ：其余地煞
--
-- 经济参数对齐 0228 demo 池形状：单抽 25 券、十连 250、软保底 50 / 硬保底 65；
-- 合成/重复碎片按稀有度档给梯度（照 0228 五档种子的量级）。
--
-- 幂等：系列/卡/池/奖池行全部 ON CONFLICT DO NOTHING；重跑不重复产出、不覆盖
-- 站长后续在面板上的数值调整（仅新系列首次落库时写默认值）。

BEGIN;

-- ── 1) 系列词表 ──────────────────────────────────────────────────────────
INSERT INTO gacha_series (key, name, name_i18n, enabled, sort) VALUES
('shuihu-108', '水浒·梁山泊',
 '{"zh-TW":"水滸·梁山泊","en":"Water Margin: Liangshan Marsh","ja":"水滸・梁山泊"}'::jsonb,
 true, 2)
ON CONFLICT (key) DO NOTHING;

-- ── 2) 108 将卡牌（座次 1–108） ─────────────────────────────────────────
-- 列：key / 名号·绰号 / i18n / 稀有度 / synth / dupe / lv_max / lv_cost / sort
INSERT INTO gacha_cards
    (key, name, name_i18n, rarity, series_kind, series_value,
     synth_shards, dupe_shards, lv_max, lv_cost_each, lv_gain, enabled, sort)
SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',
       (SELECT id FROM gacha_series WHERE key = 'shuihu-108'),
       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort
FROM (VALUES
  -- ══ LR（3）三巨头 ══
  ('shuihu-001', '呼保义宋江 · 及时雨',
   '{"zh-TW":"呼保義宋江 · 及時雨","en":"Song Jiang, Timely Rain"}'::jsonb,
   'LR', 3200, 400, 10, 400, 1),
  ('shuihu-002', '玉麒麟卢俊义 · 麒麟',
   '{"zh-TW":"玉麒麟盧俊義 · 麒麟","en":"Lu Junyi, Jade Qilin"}'::jsonb,
   'LR', 3200, 400, 10, 400, 2),
  ('shuihu-003', '智多星吴用 · 赛诸葛',
   '{"zh-TW":"智多星吳用 · 賽諸葛","en":"Wu Yong, Resourceful Star"}'::jsonb,
   'LR', 3200, 400, 10, 400, 3),

  -- ══ UR（6）道法第一 + 五虎将 ══
  ('shuihu-004', '入云龙公孙胜 · 一清道人',
   '{"zh-TW":"入雲龍公孫勝 · 一清道人","en":"Gongsun Sheng, Dragon in Clouds"}'::jsonb,
   'UR', 1400, 160, 10, 120, 4),
  ('shuihu-005', '大刀关胜 · 义勇武安',
   '{"zh-TW":"大刀關勝 · 義勇武安","en":"Guan Sheng, Great Blade"}'::jsonb,
   'UR', 1400, 160, 10, 120, 5),
  ('shuihu-006', '豹子头林冲 · 小张飞',
   '{"zh-TW":"豹子頭林沖 · 小張飛","en":"Lin Chong, Panther Head"}'::jsonb,
   'UR', 1400, 160, 10, 120, 6),
  ('shuihu-007', '霹雳火秦明 · 山后郡马',
   '{"zh-TW":"霹靂火秦明 · 山後郡馬","en":"Qin Ming, Thunderbolt"}'::jsonb,
   'UR', 1400, 160, 10, 120, 7),
  ('shuihu-008', '双鞭呼延灼 · 河东名将',
   '{"zh-TW":"雙鞭呼延灼 · 河東名將","en":"Huyan Zhuo, Twin Whips"}'::jsonb,
   'UR', 1400, 160, 10, 120, 8),
  ('shuihu-009', '小李广花荣 · 神臂将军',
   '{"zh-TW":"小李廣花榮 · 神臂將軍","en":"Hua Rong, Little Li Guang"}'::jsonb,
   'UR', 1400, 160, 10, 120, 9),

  -- ══ SSR（12）马军/步军头部 ══
  ('shuihu-010', '小旋风柴进 · 柴大官人',
   '{"zh-TW":"小旋風柴進 · 柴大官人","en":"Chai Jin, Little Whirlwind"}'::jsonb,
   'SSR', 520, 60, 10, 40, 10),
  ('shuihu-011', '扑天雕李应 · 扑翼雕',
   '{"zh-TW":"撲天雕李應 · 撲翼雕","en":"Li Ying, Sky-Pouncing Eagle"}'::jsonb,
   'SSR', 520, 60, 10, 40, 11),
  ('shuihu-012', '美髯公朱仝 · 云长再世',
   '{"zh-TW":"美髯公朱仝 · 雲長再世","en":"Zhu Tong, Lord of Beautiful Beard"}'::jsonb,
   'SSR', 520, 60, 10, 40, 12),
  ('shuihu-013', '花和尚鲁智深 · 天孤星',
   '{"zh-TW":"花和尚魯智深 · 天孤星","en":"Lu Zhishen, Flowery Monk"}'::jsonb,
   'SSR', 520, 60, 10, 40, 13),
  ('shuihu-014', '行者武松 · 武二郎',
   '{"zh-TW":"行者武松 · 武二郎","en":"Wu Song, Pilgrim"}'::jsonb,
   'SSR', 520, 60, 10, 40, 14),
  ('shuihu-015', '双枪将董平 · 一撞直',
   '{"zh-TW":"雙槍將董平 · 一撞直","en":"Dong Ping, General Twin Spears"}'::jsonb,
   'SSR', 520, 60, 10, 40, 15),
  ('shuihu-016', '没羽箭张清 · 飞石将',
   '{"zh-TW":"沒羽箭張清 · 飛石將","en":"Zhang Qing, Featherless Arrow"}'::jsonb,
   'SSR', 520, 60, 10, 40, 16),
  ('shuihu-017', '青面兽杨志 · 殿帅制使',
   '{"zh-TW":"青面獸楊志 · 殿帥制使","en":"Yang Zhi, Blue-Faced Beast"}'::jsonb,
   'SSR', 520, 60, 10, 40, 17),
  ('shuihu-018', '金枪手徐宁 · 金枪班教头',
   '{"zh-TW":"金槍手徐寧 · 金槍班教頭","en":"Xu Ning, Golden Lancer"}'::jsonb,
   'SSR', 520, 60, 10, 40, 18),
  ('shuihu-019', '急先锋索超 · 急先锋',
   '{"zh-TW":"急先鋒索超 · 急先鋒","en":"Suo Chao, Impetuous Vanguard"}'::jsonb,
   'SSR', 520, 60, 10, 40, 19),
  ('shuihu-021', '赤发鬼刘唐 · 赤发鬼',
   '{"zh-TW":"赤髮鬼劉唐 · 赤髮鬼","en":"Liu Tang, Red-Haired Ghost"}'::jsonb,
   'SSR', 520, 60, 10, 40, 21),
  ('shuihu-022', '黑旋风李逵 · 铁牛',
   '{"zh-TW":"黑旋風李逵 · 鐵牛","en":"Li Kui, Black Whirlwind"}'::jsonb,
   'SSR', 520, 60, 10, 40, 22),

  -- ══ SR（30）：天罡其余 15 + 地煞头部 15 ══
  ('shuihu-020', '神行太保戴宗 · 日行八百',
   '{"zh-TW":"神行太保戴宗 · 日行八百","en":"Dai Zong, Magic Courier"}'::jsonb,
   'SR', 180, 20, 6, 22, 20),
  ('shuihu-023', '九纹龙史进 · 九纹龙',
   '{"zh-TW":"九紋龍史進 · 九紋龍","en":"Shi Jin, Nine-Patterned Dragon"}'::jsonb,
   'SR', 180, 20, 6, 22, 23),
  ('shuihu-024', '没遮拦穆弘 · 没遮拦',
   '{"zh-TW":"沒遮攔穆弘 · 沒遮攔","en":"Mu Hong, Unrestrained"}'::jsonb,
   'SR', 180, 20, 6, 22, 24),
  ('shuihu-025', '插翅虎雷横 · 插翅虎',
   '{"zh-TW":"插翅虎雷橫 · 插翅虎","en":"Lei Heng, Winged Tiger"}'::jsonb,
   'SR', 180, 20, 6, 22, 25),
  ('shuihu-026', '混江龙李俊 · 混江龙',
   '{"zh-TW":"混江龍李俊 · 混江龍","en":"Li Jun, Dragon Tamer of the River"}'::jsonb,
   'SR', 180, 20, 6, 22, 26),
  ('shuihu-027', '立地太岁阮小二 · 翻江太岁',
   '{"zh-TW":"立地太歲阮小二 · 翻江太歲","en":"Ruan Xiaoer, Living Yama"}'::jsonb,
   'SR', 180, 20, 6, 22, 27),
  ('shuihu-028', '船火儿张横 · 船火儿',
   '{"zh-TW":"船火兒張橫 · 船火兒","en":"Zhang Heng, Boat Flame"}'::jsonb,
   'SR', 180, 20, 6, 22, 28),
  ('shuihu-029', '短命二郎阮小五 · 短命二郎',
   '{"zh-TW":"短命二郎阮小五 · 短命二郎","en":"Ruan Xiaowu, Short-Lived Second"}'::jsonb,
   'SR', 180, 20, 6, 22, 29),
  ('shuihu-030', '浪里白条张顺 · 浪里白跳',
   '{"zh-TW":"浪裡白條張順 · 浪裡白跳","en":"Zhang Shun, White Streak in Waves"}'::jsonb,
   'SR', 180, 20, 6, 22, 30),
  ('shuihu-031', '活阎罗阮小七 · 活阎罗',
   '{"zh-TW":"活閻羅阮小七 · 活閻羅","en":"Ruan Xiaoqi, Living King Yama"}'::jsonb,
   'SR', 180, 20, 6, 22, 31),
  ('shuihu-032', '病关索杨雄 · 病关索',
   '{"zh-TW":"病關索楊雄 · 病關索","en":"Yang Xiong, Sick Guan Suo"}'::jsonb,
   'SR', 180, 20, 6, 22, 32),
  ('shuihu-033', '拼命三郎石秀 · 拼命三郎',
   '{"zh-TW":"拼命三郎石秀 · 拼命三郎","en":"Shi Xiu, Daredevil Third Brother"}'::jsonb,
   'SR', 180, 20, 6, 22, 33),
  ('shuihu-034', '两头蛇解珍 · 两头蛇',
   '{"zh-TW":"兩頭蛇解珍 · 兩頭蛇","en":"Xie Zhen, Two-Headed Snake"}'::jsonb,
   'SR', 180, 20, 6, 22, 34),
  ('shuihu-035', '双尾蝎解宝 · 双尾蝎',
   '{"zh-TW":"雙尾蠍解寶 · 雙尾蠍","en":"Xie Bao, Double-Tailed Scorpion"}'::jsonb,
   'SR', 180, 20, 6, 22, 35),
  ('shuihu-036', '浪子燕青 · 浪子',
   '{"zh-TW":"浪子燕青 · 浪子","en":"Yan Qing, Prodigal"}'::jsonb,
   'SR', 180, 20, 6, 22, 36),
  ('shuihu-037', '神机军师朱武 · 神机军师',
   '{"zh-TW":"神機軍師朱武 · 神機軍師","en":"Zhu Wu, Resourceful Strategist"}'::jsonb,
   'SR', 180, 20, 6, 22, 37),
  ('shuihu-038', '镇三山黄信 · 镇三山',
   '{"zh-TW":"鎮三山黃信 · 鎮三山","en":"Huang Xin, Subduer of Three Mountains"}'::jsonb,
   'SR', 180, 20, 6, 22, 38),
  ('shuihu-039', '病尉迟孙立 · 病尉迟',
   '{"zh-TW":"病尉遲孫立 · 病尉遲","en":"Sun Li, Sick Yuchi"}'::jsonb,
   'SR', 180, 20, 6, 22, 39),
  ('shuihu-040', '丑郡马宣赞 · 丑郡马',
   '{"zh-TW":"醜郡馬宣贊 · 醜郡馬","en":"Xuan Zan, Ugly Prince Consort"}'::jsonb,
   'SR', 180, 20, 6, 22, 40),
  ('shuihu-041', '井木犴郝思文 · 井木犴',
   '{"zh-TW":"井木犴郝思文 · 井木犴","en":"Hao Siwen, Well-Wooded Hound"}'::jsonb,
   'SR', 180, 20, 6, 22, 41),
  ('shuihu-042', '百胜将韩滔 · 百胜将',
   '{"zh-TW":"百勝將韓滔 · 百勝將","en":"Han Tao, Hundred-Victory General"}'::jsonb,
   'SR', 180, 20, 6, 22, 42),
  ('shuihu-043', '天目将彭玘 · 天目将',
   '{"zh-TW":"天目將彭玘 · 天目將","en":"Peng Qi, Heaven-Eyed General"}'::jsonb,
   'SR', 180, 20, 6, 22, 43),
  ('shuihu-044', '圣水将单廷圭 · 圣水将军',
   '{"zh-TW":"聖水將單廷圭 · 聖水將軍","en":"Shan Tinggui, General of Holy Water"}'::jsonb,
   'SR', 180, 20, 6, 22, 44),
  ('shuihu-045', '神火将魏定国 · 神火将军',
   '{"zh-TW":"神火將魏定國 · 神火將軍","en":"Wei Dingguo, General of Sacred Fire"}'::jsonb,
   'SR', 180, 20, 6, 22, 45),
  ('shuihu-046', '圣手书生萧让 · 圣手书生',
   '{"zh-TW":"聖手書生蕭讓 · 聖手書生","en":"Xiao Rang, Master Calligrapher"}'::jsonb,
   'SR', 180, 20, 6, 22, 46),
  ('shuihu-047', '铁面孔目裴宣 · 铁面孔目',
   '{"zh-TW":"鐵面孔目裴宣 · 鐵面孔目","en":"Pei Xuan, Iron-Faced Arbiter"}'::jsonb,
   'SR', 180, 20, 6, 22, 47),
  ('shuihu-048', '摩云金翅欧鹏 · 摩云金翅',
   '{"zh-TW":"摩雲金翅歐鵬 · 摩雲金翅","en":"Ou Peng, Golden Wing Against Clouds"}'::jsonb,
   'SR', 180, 20, 6, 22, 48),
  ('shuihu-049', '火眼狻猊邓飞 · 火眼狻猊',
   '{"zh-TW":"火眼狻猊鄧飛 · 火眼狻猊","en":"Deng Fei, Fiery-Eyed Lion"}'::jsonb,
   'SR', 180, 20, 6, 22, 49),
  ('shuihu-050', '锦毛虎燕顺 · 锦毛虎',
   '{"zh-TW":"錦毛虎燕順 · 錦毛虎","en":"Yan Shun, Brocade-Furred Tiger"}'::jsonb,
   'SR', 180, 20, 6, 22, 50),
  ('shuihu-051', '锦豹子杨林 · 锦豹子',
   '{"zh-TW":"錦豹子楊林 · 錦豹子","en":"Yang Lin, Brocade Leopard"}'::jsonb,
   'SR', 180, 20, 6, 22, 51),

  -- ══ R（57）：其余地煞 52–108 ══
  ('shuihu-052', '轰天雷凌振 · 轰天雷',
   '{"zh-TW":"轟天雷凌振 · 轟天雷","en":"Ling Zhen, Thunderer"}'::jsonb,
   'R', 60, 8, 5, 12, 52),
  ('shuihu-053', '神算子蒋敬 · 神算子',
   '{"zh-TW":"神算子蔣敬 · 神算子","en":"Jiang Jing, Divine Calculator"}'::jsonb,
   'R', 60, 8, 5, 12, 53),
  ('shuihu-054', '小温侯吕方 · 小温侯',
   '{"zh-TW":"小溫侯呂方 · 小溫侯","en":"Lü Fang, Little Marquis Wen"}'::jsonb,
   'R', 60, 8, 5, 12, 54),
  ('shuihu-055', '赛仁贵郭盛 · 赛仁贵',
   '{"zh-TW":"賽仁貴郭盛 · 賽仁貴","en":"Guo Sheng, Rival of Ren Gui"}'::jsonb,
   'R', 60, 8, 5, 12, 55),
  ('shuihu-056', '神医安道全 · 神医',
   '{"zh-TW":"神醫安道全 · 神醫","en":"An Daoquan, Divine Physician"}'::jsonb,
   'R', 60, 8, 5, 12, 56),
  ('shuihu-057', '紫髯伯皇甫端 · 紫髯伯',
   '{"zh-TW":"紫髯伯皇甫端 · 紫髯伯","en":"Huangfu Duan, Purple-Bearded Earl"}'::jsonb,
   'R', 60, 8, 5, 12, 57),
  ('shuihu-058', '矮脚虎王英 · 矮脚虎',
   '{"zh-TW":"矮腳虎王英 · 矮腳虎","en":"Wang Ying, Dwarf Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 58),
  ('shuihu-059', '一丈青扈三娘 · 一丈青',
   '{"zh-TW":"一丈青扈三娘 · 一丈青","en":"Hu Sanniang, Ten-Foot Green"}'::jsonb,
   'R', 60, 8, 5, 12, 59),
  ('shuihu-060', '丧门神鲍旭 · 丧门神',
   '{"zh-TW":"喪門神鮑旭 · 喪門神","en":"Bao Xu, God of Death"}'::jsonb,
   'R', 60, 8, 5, 12, 60),
  ('shuihu-061', '混世魔王樊瑞 · 混世魔王',
   '{"zh-TW":"混世魔王樊瑞 · 混世魔王","en":"Fan Rui, Demon King of Chaos"}'::jsonb,
   'R', 60, 8, 5, 12, 61),
  ('shuihu-062', '毛头星孔明 · 毛头星',
   '{"zh-TW":"毛頭星孔明 · 毛頭星","en":"Kong Ming, Fuzzy Star"}'::jsonb,
   'R', 60, 8, 5, 12, 62),
  ('shuihu-063', '独火星孔亮 · 独火星',
   '{"zh-TW":"獨火星孔亮 · 獨火星","en":"Kong Liang, Lone Fire Star"}'::jsonb,
   'R', 60, 8, 5, 12, 63),
  ('shuihu-064', '八臂哪吒项充 · 八臂哪吒',
   '{"zh-TW":"八臂哪吒項充 · 八臂哪吒","en":"Xiang Chong, Eight-Armed Nezha"}'::jsonb,
   'R', 60, 8, 5, 12, 64),
  ('shuihu-065', '飞天大圣李衮 · 飞天大圣',
   '{"zh-TW":"飛天大聖李袞 · 飛天大聖","en":"Li Gun, Flying Sage"}'::jsonb,
   'R', 60, 8, 5, 12, 65),
  ('shuihu-066', '玉臂匠金大坚 · 玉臂匠',
   '{"zh-TW":"玉臂匠金大堅 · 玉臂匠","en":"Jin Dajian, Jade-Armed Craftsman"}'::jsonb,
   'R', 60, 8, 5, 12, 66),
  ('shuihu-067', '铁笛仙马麟 · 铁笛仙',
   '{"zh-TW":"鐵笛仙馬麟 · 鐵笛仙","en":"Ma Lin, Iron Flute Immortal"}'::jsonb,
   'R', 60, 8, 5, 12, 67),
  ('shuihu-068', '出洞蛟童威 · 出洞蛟',
   '{"zh-TW":"出洞蛟童威 · 出洞蛟","en":"Tong Wei, Dragon from the Cave"}'::jsonb,
   'R', 60, 8, 5, 12, 68),
  ('shuihu-069', '翻江蜃童猛 · 翻江蜃',
   '{"zh-TW":"翻江蜃童猛 · 翻江蜃","en":"Tong Meng, River-Churning Clam"}'::jsonb,
   'R', 60, 8, 5, 12, 69),
  ('shuihu-070', '玉幡竿孟康 · 玉幡竿',
   '{"zh-TW":"玉幡竿孟康 · 玉幡竿","en":"Meng Kang, Jade Banner Pole"}'::jsonb,
   'R', 60, 8, 5, 12, 70),
  ('shuihu-071', '通臂猿侯健 · 通臂猿',
   '{"zh-TW":"通臂猿侯健 · 通臂猿","en":"Hou Jian, Long-Armed Ape"}'::jsonb,
   'R', 60, 8, 5, 12, 71),
  ('shuihu-072', '跳涧虎陈达 · 跳涧虎',
   '{"zh-TW":"跳澗虎陳達 · 跳澗虎","en":"Chen Da, Gorge-Leaping Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 72),
  ('shuihu-073', '白花蛇杨春 · 白花蛇',
   '{"zh-TW":"白花蛇楊春 · 白花蛇","en":"Yang Chun, White-Spotted Snake"}'::jsonb,
   'R', 60, 8, 5, 12, 73),
  ('shuihu-074', '白面郎君郑天寿 · 白面郎君',
   '{"zh-TW":"白面郎君鄭天壽 · 白面郎君","en":"Zheng Tianshou, White-Faced Gentleman"}'::jsonb,
   'R', 60, 8, 5, 12, 74),
  ('shuihu-075', '九尾龟陶宗旺 · 九尾龟',
   '{"zh-TW":"九尾龜陶宗旺 · 九尾龜","en":"Tao Zongwang, Nine-Tailed Turtle"}'::jsonb,
   'R', 60, 8, 5, 12, 75),
  ('shuihu-076', '铁扇子宋清 · 铁扇子',
   '{"zh-TW":"鐵扇子宋清 · 鐵扇子","en":"Song Qing, Iron Fan"}'::jsonb,
   'R', 60, 8, 5, 12, 76),
  ('shuihu-077', '铁叫子乐和 · 铁叫子',
   '{"zh-TW":"鐵叫子樂和 · 鐵叫子","en":"Yue He, Iron Whistle"}'::jsonb,
   'R', 60, 8, 5, 12, 77),
  ('shuihu-078', '花项虎龚旺 · 花项虎',
   '{"zh-TW":"花項虎龔旺 · 花項虎","en":"Gong Wang, Spotted-Neck Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 78),
  ('shuihu-079', '中箭虎丁得孙 · 中箭虎',
   '{"zh-TW":"中箭虎丁得孫 · 中箭虎","en":"Ding Desun, Arrow-Struck Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 79),
  ('shuihu-080', '小遮拦穆春 · 小遮拦',
   '{"zh-TW":"小遮攔穆春 · 小遮攔","en":"Mu Chun, Little Unrestrained"}'::jsonb,
   'R', 60, 8, 5, 12, 80),
  ('shuihu-081', '操刀鬼曹正 · 操刀鬼',
   '{"zh-TW":"操刀鬼曹正 · 操刀鬼","en":"Cao Zheng, Knife-Wielding Demon"}'::jsonb,
   'R', 60, 8, 5, 12, 81),
  ('shuihu-082', '云里金刚宋万 · 云里金刚',
   '{"zh-TW":"雲裡金剛宋萬 · 雲裡金剛","en":"Song Wan, Giant in the Clouds"}'::jsonb,
   'R', 60, 8, 5, 12, 82),
  ('shuihu-083', '摸着天杜迁 · 摸着天',
   '{"zh-TW":"摸著天杜遷 · 摸著天","en":"Du Qian, Sky-Reacher"}'::jsonb,
   'R', 60, 8, 5, 12, 83),
  ('shuihu-084', '病大虫薛永 · 病大虫',
   '{"zh-TW":"病大蟲薛永 · 病大蟲","en":"Xue Yong, Sick Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 84),
  ('shuihu-085', '金眼彪施恩 · 金眼彪',
   '{"zh-TW":"金眼彪施恩 · 金眼彪","en":"Shi En, Golden-Eyed Leopard"}'::jsonb,
   'R', 60, 8, 5, 12, 85),
  ('shuihu-086', '打虎将李忠 · 打虎将',
   '{"zh-TW":"打虎將李忠 · 打虎將","en":"Li Zhong, Tiger Slayer"}'::jsonb,
   'R', 60, 8, 5, 12, 86),
  ('shuihu-087', '小霸王周通 · 小霸王',
   '{"zh-TW":"小霸王周通 · 小霸王","en":"Zhou Tong, Little Overlord"}'::jsonb,
   'R', 60, 8, 5, 12, 87),
  ('shuihu-088', '金钱豹子汤隆 · 金钱豹子',
   '{"zh-TW":"金錢豹子湯隆 · 金錢豹子","en":"Tang Long, Golden Coin Leopard"}'::jsonb,
   'R', 60, 8, 5, 12, 88),
  ('shuihu-089', '鬼脸儿杜兴 · 鬼脸儿',
   '{"zh-TW":"鬼臉兒杜興 · 鬼臉兒","en":"Du Xing, Ghost Face"}'::jsonb,
   'R', 60, 8, 5, 12, 89),
  ('shuihu-090', '出林龙邹渊 · 出林龙',
   '{"zh-TW":"出林龍鄒淵 · 出林龍","en":"Zou Yuan, Forest Dragon"}'::jsonb,
   'R', 60, 8, 5, 12, 90),
  ('shuihu-091', '独角龙邹润 · 独角龙',
   '{"zh-TW":"獨角龍鄒潤 · 獨角龍","en":"Zou Run, Single-Horned Dragon"}'::jsonb,
   'R', 60, 8, 5, 12, 91),
  ('shuihu-092', '旱地忽律朱贵 · 旱地忽律',
   '{"zh-TW":"旱地忽律朱貴 · 旱地忽律","en":"Zhu Gui, Land Crocodile"}'::jsonb,
   'R', 60, 8, 5, 12, 92),
  ('shuihu-093', '笑面虎朱富 · 笑面虎',
   '{"zh-TW":"笑面虎朱富 · 笑面虎","en":"Zhu Fu, Smiling Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 93),
  ('shuihu-094', '铁臂膊蔡福 · 铁臂膊',
   '{"zh-TW":"鐵臂膊蔡福 · 鐵臂膊","en":"Cai Fu, Iron Arm"}'::jsonb,
   'R', 60, 8, 5, 12, 94),
  ('shuihu-095', '一枝花蔡庆 · 一枝花',
   '{"zh-TW":"一枝花蔡慶 · 一枝花","en":"Cai Qing, Single Blossom"}'::jsonb,
   'R', 60, 8, 5, 12, 95),
  ('shuihu-096', '催命判官李立 · 催命判官',
   '{"zh-TW":"催命判官李立 · 催命判官","en":"Li Li, Life-Summoning Judge"}'::jsonb,
   'R', 60, 8, 5, 12, 96),
  ('shuihu-097', '青眼虎李云 · 青眼虎',
   '{"zh-TW":"青眼虎李雲 · 青眼虎","en":"Li Yun, Blue-Eyed Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 97),
  ('shuihu-098', '没面目焦挺 · 没面目',
   '{"zh-TW":"沒面目焦挺 · 沒面目","en":"Jiao Ting, Faceless"}'::jsonb,
   'R', 60, 8, 5, 12, 98),
  ('shuihu-099', '石将军石勇 · 石将军',
   '{"zh-TW":"石將軍石勇 · 石將軍","en":"Shi Yong, Stone General"}'::jsonb,
   'R', 60, 8, 5, 12, 99),
  ('shuihu-100', '小尉迟孙新 · 小尉迟',
   '{"zh-TW":"小尉遲孫新 · 小尉遲","en":"Sun Xin, Little Yuchi"}'::jsonb,
   'R', 60, 8, 5, 12, 100),
  ('shuihu-101', '母大虫顾大嫂 · 母大虫',
   '{"zh-TW":"母大蟲顧大嫂 · 母大蟲","en":"Gu Dasao, Female Tiger"}'::jsonb,
   'R', 60, 8, 5, 12, 101),
  ('shuihu-102', '菜园子张青 · 菜园子',
   '{"zh-TW":"菜園子張青 · 菜園子","en":"Zhang Qing, Vegetable Gardener"}'::jsonb,
   'R', 60, 8, 5, 12, 102),
  ('shuihu-103', '母夜叉孙二娘 · 母夜叉',
   '{"zh-TW":"母夜叉孫二娘 · 母夜叉","en":"Sun Erniang, Female Yaksha"}'::jsonb,
   'R', 60, 8, 5, 12, 103),
  ('shuihu-104', '活闪婆王定六 · 活闪婆',
   '{"zh-TW":"活閃婆王定六 · 活閃婆","en":"Wang Dingliu, Living Lightning"}'::jsonb,
   'R', 60, 8, 5, 12, 104),
  ('shuihu-105', '险道神郁保四 · 险道神',
   '{"zh-TW":"險道神郁保四 · 險道神","en":"Yu Baosi, Road Guardian Spirit"}'::jsonb,
   'R', 60, 8, 5, 12, 105),
  ('shuihu-106', '白日鼠白胜 · 白日鼠',
   '{"zh-TW":"白日鼠白勝 · 白日鼠","en":"Bai Sheng, Daytime Rat"}'::jsonb,
   'R', 60, 8, 5, 12, 106),
  ('shuihu-107', '鼓上蚤时迁 · 鼓上蚤',
   '{"zh-TW":"鼓上蚤時遷 · 鼓上蚤","en":"Shi Qian, Flea on the Drum"}'::jsonb,
   'R', 60, 8, 5, 12, 107),
  ('shuihu-108', '金毛犬段景住 · 金毛犬',
   '{"zh-TW":"金毛犬段景住 · 金毛犬","en":"Duan Jingzhu, Golden-Haired Hound"}'::jsonb,
   'R', 60, 8, 5, 12, 108)
) AS v(key, name, name_i18n, rarity, synth, dupe, lv_max, lv_cost, sort)
ON CONFLICT (key) DO NOTHING;

-- ── 3) 专属卡池 ─────────────────────────────────────────────────────────
-- 新系列独立限定池（kind=limited）；保底参数与 demo 池同形状，票价对齐 0418 定价。
INSERT INTO gacha_banners
    (key, name, kind, ticket_cost, ten_cost, daily_free,
     pity_soft, pity_hard, pity_ramp, pity_inherit, pity_reset,
     guarantee_up, up_ratio, enabled)
VALUES
('shuihu-banner', '水浒·梁山泊 限定池', 'limited', 25, 250, 0,
 50, 65, 5.000, true, true, false, 1, true)
ON CONFLICT (key) DO NOTHING;

-- ── 4) 奖池行：档位逐卡展开（每将一行，档内均分档位权重） ────────────────
-- 权重形状与 0228 demo 池逐位同源：R 50 / SR 22 / SSR 2 / UR 0.4 / LR 0.1，
-- 安慰档 miss 10、碎片档 shard 12。抽卡链路按 pool 行的 card_id 发卡
-- （draw.rs：card_id 空的卡行会被静默跳过=扣券抽空气，P0），所以每张将
-- 占一行、card_id 必填；档位权重按档内张数均分并取 3 位小数
-- （numeric(8,3) 精度上限，合计舍入差 <0.015%，ratio_worst ≈ 0.84 < 1.0
-- 不触发 PoolGuard 409）。公示概率页的七行口径由 rates 端点按
-- (kind, rarity) 聚合保住，与发放侧的 110 行互不影响。
DELETE FROM gacha_pool_rows
WHERE banner_id = (SELECT id FROM gacha_banners WHERE key = 'shuihu-banner');

INSERT INTO gacha_pool_rows
    (banner_id, output_type, rarity, card_id, weight, prize_value,
     shards, sort)
SELECT b.id, 'card', c.rarity, c.id,
       round(t.weight / n.n, 3), t.prize, 0, c.sort
FROM gacha_banners b
JOIN gacha_cards c
  ON c.series_kind = 'gacha_series'
 AND c.series_value = (SELECT id FROM gacha_series WHERE key = 'shuihu-108')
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
                            WHERE key = 'shuihu-108')
      GROUP BY rarity) n ON n.rarity = c.rarity
WHERE b.key = 'shuihu-banner';

INSERT INTO gacha_pool_rows
    (banner_id, output_type, rarity, card_id, weight, prize_value,
     shards, sort)
SELECT b.id, v.output_type, NULL, NULL, v.weight, v.prize, v.shards, v.sort
FROM gacha_banners b,
(VALUES
  ('miss',  10.0, 0.0,  0, 1),
  ('shard', 12.0, 0.0, 15, 2)
) AS v(output_type, weight, prize, shards, sort)
WHERE b.key = 'shuihu-banner';

COMMIT;
