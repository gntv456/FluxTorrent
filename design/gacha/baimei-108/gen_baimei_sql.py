# -*- coding: utf-8 -*-
"""读 roster.py 生成百美千娇 108 卡种子迁移 0569_baimei_108.sql。

口径对齐 0533 水浒 / 0539 西游 / 0558 红楼 / 0563 三国：
- 系列 baimei-108「百美千娇」+ 108 佳丽卡 + 专属池 baimei-banner；
- 分层 LR3 / UR6 / SSR12 / SR30 / R57；档位经济参数同既有池；
- 奖池档位逐卡展开、档内均分权重；miss/shard 安慰行；幂等 ON CONFLICT DO NOTHING。
"""
import json
from pathlib import Path

import roster

ROOT = Path(r"D:\FluxTorrent")
SQL_FILE = ROOT / "apps" / "api" / "migrations" / "0569_baimei_108.sql"

SERIES_KEY = "baimei-108"
BANNER_KEY = "baimei-banner"


def sql_str(s: str) -> str:
    return s.replace("'", "''")


def main() -> None:
    cards = []
    for i, (_sort, zh, zht, en, rarity) in enumerate(roster.ROSTER, start=1):
        key = f"baimei-{i:03d}"
        synth, dupe, lv_max, lv_cost = roster.RARITY_PARAMS[rarity]
        i18n = json.dumps(
            {"zh-TW": zht, "en": en}, ensure_ascii=False
        )
        cards.append((key, zh, i18n, rarity, synth, dupe, lv_max, lv_cost, i))

    assert len(cards) == 108, len(cards)

    lines = []
    lines += [
        "-- 0569_baimei_108.sql — 抽卡内容系列「百美千娇」：108 佳丽卡牌种子 + 专属池",
        "--",
        "-- 内容进包纪律（0228 / 0532 / 0536 / 0558 / 0563 同口径）：机制在代码，卡牌词汇与卡池",
        "-- 配置走本迁移 SQL；系列绑 gacha_series。卡面原画 art_asset 留空，原画到位后由 0570 回填。",
        "-- 名单口径：传统四大美人、后妃命妇、秦淮名伎、神话仙姬、侠义侠女、才女诗姬与古典小说",
        "-- 女性形象；key 末三位 = 次序（baimei-001 … 108），与既有红楼/三国/水浒/西游谱系不重复。",
        "-- 分层对齐 0533 水浒 / 0539 西游 / 0558 红楼 / 0563 三国：LR3 / UR6 / SSR12 / SR30 / R57 = 108。",
        "-- 经济参数、奖池权重、保底形状与 0558 红楼池逐位同源；幂等 ON CONFLICT DO NOTHING。",
        "",
        "-- 站点守卫：gacha_rarities 为空 = 本站点未启用抽卡；无种子时整段跳过。",
        "DO $gacha_guard$",
        "BEGIN",
        "  IF NOT EXISTS (SELECT 1 FROM gacha_rarities) THEN",
        "    RAISE NOTICE '0569 skipped: gacha_rarities empty (gacha not enabled)';",
        "    RETURN;",
        "  END IF;",
        "",
        "-- ── 1) 系列词表 ────────────────────────────────────────────────────────",
        "INSERT INTO gacha_series (key, name, name_i18n, enabled, sort) VALUES",
        "('baimei-108', '百美千娇',",
        " '{\"zh-TW\":\"百美千嬌\",\"en\":\"A Hundred Beauties: Maidens in Bloom\",\"ja\":\"百美千嬌\"}'::jsonb,",
        " true, 6)",
        "ON CONFLICT (key) DO NOTHING;",
        "",
        "-- ── 2) 108 佳丽卡牌 ────────────────────────────────────────────────────",
        "INSERT INTO gacha_cards",
        "    (key, name, name_i18n, rarity, series_kind, series_value,",
        "     synth_shards, dupe_shards, lv_max, lv_cost_each,",
        "     lv_gain, enabled, sort)",
        "SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',",
        "       (SELECT id FROM gacha_series WHERE key = 'baimei-108'),",
        "       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort",
        "FROM (VALUES",
    ]

    row_lines = []
    for key, zh, i18n, rarity, synth, dupe, lv_max, lv_cost, sort in cards:
        row_lines.append(
            f"  ('{key}', '{sql_str(zh)}',\n"
            f"   '{sql_str(i18n)}'::jsonb,\n"
            f"   '{rarity}', {synth}, {dupe}, {lv_max}, {lv_cost}, {sort}),"
        )
    row_lines[-1] = row_lines[-1].rstrip(",")
    lines += row_lines

    lines += [
        ") AS v(key, name, name_i18n, rarity,",
        "          synth, dupe, lv_max, lv_cost, sort)",
        "ON CONFLICT (key) DO NOTHING;",
        "",
        "-- ── 3) 专属卡池 ────────────────────────────────────────────────────────",
        "INSERT INTO gacha_banners",
        "    (key, name, kind, ticket_cost, ten_cost, daily_free,",
        "     pity_soft, pity_hard, pity_ramp, pity_inherit, pity_reset,",
        "     guarantee_up, up_ratio, enabled)",
        "VALUES",
        "('baimei-banner', '百美千娇 限定池', 'limited', 25, 250, 0,",
        " 50, 65, 5.000, true, true, false, 1, true)",
        "ON CONFLICT (key) DO NOTHING;",
        "",
        "-- ── 4) 奖池行：档位逐卡展开（档内均分档位权重） ─────────────────────────",
        "DELETE FROM gacha_pool_rows WHERE banner_id = (SELECT id FROM gacha_banners WHERE key = 'baimei-banner');",
        "",
        "INSERT INTO gacha_pool_rows",
        "    (banner_id, output_type, rarity, card_id, weight, prize_value,",
        "     shards, sort)",
        "SELECT b.id, 'card', c.rarity, c.id,",
        "       round(t.weight / n.n, 3), t.prize, 0, c.sort",
        "FROM gacha_banners b",
        "JOIN gacha_cards c",
        "  ON c.series_kind = 'gacha_series'",
        " AND c.series_value = (SELECT id FROM gacha_series WHERE key = 'baimei-108')",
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
        "        AND series_value = (SELECT id FROM gacha_series WHERE key = 'baimei-108')",
        "      GROUP BY rarity) n ON n.rarity = c.rarity",
        "WHERE b.key = 'baimei-banner';",
        "",
        "INSERT INTO gacha_pool_rows",
        "    (banner_id, output_type, rarity, card_id, weight, prize_value,",
        "     shards, sort)",
        "SELECT b.id, v.output_type, NULL, NULL, v.weight, v.prize, v.shards, v.sort",
        "FROM gacha_banners b,",
        "(VALUES",
        "  ('miss',  10.0, 0.0,  0, 1),",
        "  ('shard', 12.0, 0.0, 15, 2)",
        ") AS v(output_type, weight, prize, shards, sort)",
        "WHERE b.key = 'baimei-banner';",
        "",
        "END $gacha_guard$;",
        "",
    ]

    SQL_FILE.write_text("\n".join(lines), encoding="utf-8", newline="\n")
    print(f"written {len(cards)} cards -> {SQL_FILE}")


if __name__ == "__main__":
    main()
