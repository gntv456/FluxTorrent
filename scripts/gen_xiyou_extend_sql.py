#!/usr/bin/env python3
"""生成 0538 西游扩展种子迁移：60 → 108，补 SR12 + R36。

- 新卡 key xiyou-061 … xiyou-108，art_asset 留空，原画到位后由 0539 回填。
- 奖池行按系列成员重建（档位均分），与 0536 同构；幂等 ON CONFLICT DO NOTHING。
- 分层对齐水浒 108：LR3 / UR6 / SSR12 / SR30 / R57。
"""
import json
from pathlib import Path

ROOT = Path(r"D:\FluxTorrent")
# ⚠不再直写迁移目录：0538 已重命名 0539 并登记 checksum（已应用），
# 脚本产物与入库版有手工差，误覆写会炸 sqlx 校验。输出到 preview。
SQL_FILE = ROOT / "design" / "gacha" / "xiyou-60" / "preview_extend.sql"

# (key, 名号, zh-TW, en, rarity, sort)
SR = 180, 20, 6, 22
R = 60, 8, 5, 12

CARDS = [
    # ── SR 12（061–072）重要仙真 / 一线劫难主角 ──
    ("xiyou-061", "九灵元圣 · 九头狮子", "九靈元聖 · 九頭獅子",
     "Nine-Headed Lion Sage, King of Spirits", "SR", 61),
    ("xiyou-062", "九头虫 · 碧波潭驸马", "九頭蟲 · 碧波潭駙馬",
     "Nine-Headed Worm, Consort of Blue Wave Lake", "SR", 62),
    ("xiyou-063", "黄狮精 · 竹节山", "黃獅精 · 竹節山",
     "Yellow Lion Demon of Bamboo Joint Mountain", "SR", 63),
    ("xiyou-064", "玉面狐狸 · 积雷山", "玉面狐狸 · 積雷山",
     "Jade-Faced Fox of Thunder Peak Mountain", "SR", 64),
    ("xiyou-065", "虎力大仙 · 车迟国师", "虎力大仙 · 車遲國師",
     "Tiger Power Immortal, Master of Chechi", "SR", 65),
    ("xiyou-066", "鹿力大仙 · 车迟国师", "鹿力大仙 · 車遲國師",
     "Deer Power Immortal, Master of Chechi", "SR", 66),
    ("xiyou-067", "羊力大仙 · 车迟国师", "羊力大仙 · 車遲國師",
     "Goat Power Immortal, Master of Chechi", "SR", 67),
    ("xiyou-068", "辟寒大王 · 金平府犀精", "辟寒大王 · 金平府犀精",
     "Cold-Averting King, Rhinoceros Demon", "SR", 68),
    ("xiyou-069", "辟暑大王 · 金平府犀精", "辟暑大王 · 金平府犀精",
     "Heat-Averting King, Rhinoceros Demon", "SR", 69),
    ("xiyou-070", "辟尘大王 · 金平府犀精", "辟塵大王 · 金平府犀精",
     "Dust-Averting King, Rhinoceros Demon", "SR", 70),
    ("xiyou-071", "灵吉菩萨 · 定风飞龙", "靈吉菩薩 · 定風飛龍",
     "Lingji Bodhisattva, Wind-Subduing Dragon", "SR", 71),
    ("xiyou-072", "太乙救苦天尊 · 东极青华", "太乙救苦天尊 · 東極青華",
     "Taiyi Saviour Heavenly Lord", "SR", 72),

    # ── R 36（073–108）其余妖魔 / 水族 / 仙真 / 凡人 / 地府 / 小妖 ──
    ("xiyou-073", "万圣龙王 · 碧波潭", "萬聖龍王 · 碧波潭",
     "Holy Dragon King of Blue Wave Lake", "R", 73),
    ("xiyou-074", "万圣公主 · 碧波潭", "萬聖公主 · 碧波潭",
     "Princess of Blue Wave Lake", "R", 74),
    ("xiyou-075", "通天河老鼋 · 灵龟", "通天河老黿 · 靈龜",
     "Old Turtle of Tongtian River", "R", 75),
    ("xiyou-076", "袁守诚 · 长安神算", "袁守誠 · 長安神算",
     "Yuan Shoucheng, Diviner of Chang'an", "R", 76),
    ("xiyou-077", "乌巢禅师 · 浮屠山", "烏巢禪師 · 浮屠山",
     "Nest Priest of Buddha Peak Mountain", "R", 77),
    ("xiyou-078", "四大天王 · 护教天门", "四大天王 · 護教天門",
     "Four Heavenly Kings of the Gate", "R", 78),
    ("xiyou-079", "崔判官 · 幽冥掌籍", "崔判官 · 幽冥掌籍",
     "Judge Cui, Registrar of the Underworld", "R", 79),
    ("xiyou-080", "十殿阎罗 · 幽冥地府", "十殿閻羅 · 幽冥地府",
     "Ten Kings of the Underworld", "R", 80),
    ("xiyou-081", "陈光蕊 · 唐僧之父", "陳光蕊 · 唐僧之父",
     "Chen Guangrui, Father of Sanzang", "R", 81),
    ("xiyou-082", "殷温娇 · 唐僧之母", "殷溫嬌 · 唐僧之母",
     "Yin Wenjiao, Mother of Sanzang", "R", 82),
    ("xiyou-083", "奔波儿灞 · 碧波潭鲇精", "奔波兒灞 · 碧波潭鯰精",
     "Benbo Erba, Catfish Demon", "R", 83),
    ("xiyou-084", "灞波儿奔 · 碧波潭黑鱼精", "灞波兒奔 · 碧波潭黑魚精",
     "Bobo Erben, Black Fish Demon", "R", 84),
    ("xiyou-085", "精细鬼 · 莲花洞小妖", "精細鬼 · 蓮花洞小妖",
     "Subtle Ghost, Little Demon of Lotus Cave", "R", 85),
    ("xiyou-086", "伶俐虫 · 莲花洞小妖", "伶俐蟲 · 蓮花洞小妖",
     "Clever Worm, Little Demon of Lotus Cave", "R", 86),
    ("xiyou-087", "小钻风 · 狮驼岭巡山", "小鑽風 · 獅駝嶺巡山",
     "Little Wind-Piercer, Lion Camel Scout", "R", 87),
    ("xiyou-088", "虎先锋 · 黄风岭", "虎先鋒 · 黃風嶺",
     "Tiger Vanguard of Yellow Wind Ridge", "R", 88),
    ("xiyou-089", "白衣秀士 · 黑风山蛇精", "白衣秀士 · 黑風山蛇精",
     "White-Clad Scholar, Snake Demon of Black Wind", "R", 89),
    ("xiyou-090", "凌虚子 · 黑风山狼精", "凌虛子 · 黑風山狼精",
     "Master Lingxu, Wolf Demon of Black Wind", "R", 90),
    ("xiyou-091", "如意真仙 · 解阳山", "如意真仙 · 解陽山",
     "Ruyi True Immortal of Jieyang Mountain", "R", 91),
    ("xiyou-092", "玉兔精 · 天竺国假公主", "玉兔精 · 天竺國假公主",
     "Jade Rabbit Spirit, False Princess of Tianzhu", "R", 92),
    ("xiyou-093", "太阴星君 · 月宫", "太陰星君 · 月宮",
     "Lunar Star Lord of the Moon Palace", "R", 93),
    ("xiyou-094", "天竺国真公主", "天竺國真公主",
     "True Princess of Tianzhu Kingdom", "R", 94),
    ("xiyou-095", "十八公 · 木仙庵松精", "十八公 · 木仙庵松精",
     "Elder Eighteen, Pine Spirit of Wood Hermitage", "R", 95),
    ("xiyou-096", "孤直公 · 木仙庵柏精", "孤直公 · 木仙庵柏精",
     "Lord Solitary Straight, Cypress Spirit", "R", 96),
    ("xiyou-097", "凌空子 · 木仙庵桧精", "凌空子 · 木仙庵檜精",
     "Master Lingkong, Juniper Spirit", "R", 97),
    ("xiyou-098", "拂云叟 · 木仙庵竹精", "拂雲叟 · 木仙庵竹精",
     "Old Man Cloud-Brush, Bamboo Spirit", "R", 98),
    ("xiyou-099", "赤身鬼 · 木仙庵枫精", "赤身鬼 · 木仙庵楓精",
     "Naked Red Ghost, Maple Spirit", "R", 99),
    ("xiyou-100", "陈澄 · 通天河老者", "陳澄 · 通天河老者",
     "Chen Cheng, Elder of Tongtian River", "R", 100),
    ("xiyou-101", "陈清 · 通天河老者", "陳清 · 通天河老者",
     "Chen Qing, Elder of Tongtian River", "R", 101),
    ("xiyou-102", "车迟国国王", "車遲國國王",
     "King of Chechi Kingdom", "R", 102),
    ("xiyou-103", "乌鸡国国王", "烏雞國國王",
     "King of Wuji Kingdom", "R", 103),
    ("xiyou-104", "比丘国国王", "比丘國國王",
     "King of Biqiu Kingdom", "R", 104),
    ("xiyou-105", "朱紫国国王", "朱紫國國王",
     "King of Zhuzi Kingdom", "R", 105),
    ("xiyou-106", "金圣宫娘娘 · 朱紫国", "聖金宮娘娘 · 朱紫國",
     "Lady Jinsheng, Consort of Zhuzi", "R", 106),
    ("xiyou-107", "值日功曹 · 护教天神", "值日功曹 · 護教天神",
     "Day-Value Officer, Guardian Deity", "R", 107),
    ("xiyou-108", "六丁六甲 · 护教神将", "六丁六甲 · 護教神將",
     "Six Ding and Six Jia Guardian Generals", "R", 108),
]

ECON = {"SR": SR, "R": R}


def esc(s: str) -> str:
    """SQL 字符串字面量转义：单引号双写（standard_conforming_strings 不认 \\'）。"""
    return s.replace("'", "''")


def i18n(zh_tw: str, en: str) -> str:
    return json.dumps({"zh-TW": zh_tw, "en": en}, ensure_ascii=False)


def main() -> None:
    assert len(CARDS) == 48, len(CARDS)
    sr = sum(1 for c in CARDS if c[4] == "SR")
    rr = sum(1 for c in CARDS if c[4] == "R")
    assert (sr, rr) == (12, 36), (sr, rr)

    head = [
        "-- 0538_xiyou_extend.sql — 西游·取经路 扩展种子：60 → 108（补 SR12 + R36）",
        "--",
        "-- 分层对齐 0533 水浒 108：LR3 / UR6 / SSR12 / SR30 / R57。",
        "-- 新增卡 xiyou-061 … xiyou-108，art_asset 留空，原画到位后由 0539 回填。",
        "-- 奖池行按系列成员重建（档位均分），与 0536 同构；幂等 ON CONFLICT DO NOTHING。",
        "",
        "BEGIN;",
        "",
        "-- ── 1) 扩展 48 张卡牌 ──────────────────────────────────────────────",
        "INSERT INTO gacha_cards",
        "    (key, name, name_i18n, rarity, series_kind, series_value,",
        "     synth_shards, dupe_shards, lv_max, lv_cost_each,",
        "     lv_gain, enabled, sort)",
        "SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',",
        "       (SELECT id FROM gacha_series WHERE key = 'xiyou-60'),",
        "       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort",
        "FROM (VALUES",
    ]

    rows = []
    for key, name, zh_tw, en, rarity, sort in CARDS:
        synth, dupe, lv_max, lv_cost = ECON[rarity]
        rows.append(
            f"  ('{esc(key)}', '{esc(name)}',\n"
            f"   '{esc(i18n(zh_tw, en))}'::jsonb,\n"
            f"   '{rarity}', {synth}, {dupe}, {lv_max}, {lv_cost}, {sort})"
        )

    tail_values = [
        ") AS v(key, name, name_i18n, rarity,",
        "          synth, dupe, lv_max, lv_cost, sort)",
        "ON CONFLICT (key) DO NOTHING;",
        "",
        "-- ── 2) 重建 xiyou-banner 奖池行（按全系列 108 张档位均分） ──────────",
        "DELETE FROM gacha_pool_rows",
        "WHERE banner_id = (SELECT id FROM gacha_banners",
        "                   WHERE key = 'xiyou-banner');",
        "",
        "INSERT INTO gacha_pool_rows",
        "    (banner_id, output_type, rarity, card_id, weight, prize_value,",
        "     shards, sort)",
        "SELECT b.id, 'card', c.rarity, c.id,",
        "       round(t.weight / n.n, 3), t.prize, 0, c.sort",
        "FROM gacha_banners b",
        "JOIN gacha_cards c",
        "  ON c.series_kind = 'gacha_series'",
        " AND c.series_value = (SELECT id FROM gacha_series",
        "                       WHERE key = 'xiyou-60')",
        "JOIN (VALUES",
        "  ('R',   50.0::numeric,    8.0::numeric),",
        "  ('SR',  22.0,  20.0),",
        "  ('SSR',  2.0, 200.0),",
        "  ('UR',   0.4, 800.0),",
        "  ('LR',   0.1, 3000.0)",
        ") AS t(rarity, weight, prize) ON t.rarity = c.rarity",
        "JOIN (SELECT rarity, count(*)::numeric AS n",
        "      FROM gacha_cards",
        "      WHERE series_kind = 'gacha_series'",
        "        AND series_value = (SELECT id FROM gacha_series",
        "                            WHERE key = 'xiyou-60')",
        "      GROUP BY rarity) n ON n.rarity = c.rarity",
        "WHERE b.key = 'xiyou-banner';",
        "",
        "INSERT INTO gacha_pool_rows",
        "    (banner_id, output_type, rarity, card_id, weight, prize_value,",
        "     shards, sort)",
        "SELECT b.id, v.output_type, NULL, NULL,",
        "       v.weight, v.prize, v.shards, v.sort",
        "FROM gacha_banners b,",
        "(VALUES",
        "  ('miss',  10.0, 0.0,  0, 1),",
        "  ('shard', 12.0, 0.0, 15, 2)",
        ") AS v(output_type, weight, prize, shards, sort)",
        "WHERE b.key = 'xiyou-banner';",
        "",
        "COMMIT;",
        "",
    ]

    body = ",\n".join(rows)
    sql = "\n".join(head + [body] + tail_values)
    # Path.write_text 无 newline 形参（3.11），走 open 定死 LF
    with open(SQL_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write(sql)
    print(f"written {len(CARDS)} cards (SR {sr}, R {rr}) -> {SQL_FILE}")


if __name__ == "__main__":
    main()
