#!/usr/bin/env python3
"""读 roster-extra.json 生成 0538 西游扩编迁移（60 → 108）。

- 新增 48 张卡（xiyou-061 … xiyou-108），分层对齐水浒 0533：SR30 / R57；
- 奖池按系列当前全量（108 张）重算档内均分，覆盖 0536 按 60 张算出的旧权重；
- 幂等：新卡 ON CONFLICT DO NOTHING；奖池行先 DELETE 再重建。
"""
import json
from collections import Counter
from pathlib import Path

ROOT = Path(r"D:\FluxTorrent")
ROSTER = ROOT / "design" / "gacha" / "xiyou-60" / "roster-extra.json"
# ⚠不再直写 0538：迁移已应用（checksum 台账），脚本产物与最终入库版本
# 有手工差（图床回填等），误覆写会炸 sqlx 校验循环重启。输出到 preview。
SQL_FILE = ROOT / "design" / "gacha" / "xiyou-60" / "preview_extra.sql"

ECON = {
    "LR": (3200, 400, 10, 400),
    "UR": (1400, 160, 10, 120),
    "SSR": (520, 60, 10, 40),
    "SR": (180, 20, 6, 22),
    "R": (60, 8, 5, 12),
}


def esc(s: str) -> str:
    return s.replace("'", "''")


def main() -> None:
    cards = json.loads(ROSTER.read_text(encoding="utf-8"))["cards"]

    # ── 断言校验 ──────────────────────────────────────────────────────
    assert len(cards) == 48, f"expected 48, got {len(cards)}"
    rar = Counter(c["rarity"] for c in cards)
    assert rar == {"SR": 12, "R": 36}, f"rarity mismatch: {rar}"
    keys = [c["key"] for c in cards]
    sorts = [c["sort"] for c in cards]
    assert len(set(keys)) == 48, "duplicate key"
    assert len(set(sorts)) == 48, "duplicate sort"
    assert keys[0] == "xiyou-061" and keys[-1] == "xiyou-108"
    assert sorts[0] == 61 and sorts[-1] == 108
    for c in cards:
        assert c["rarity"] in ECON, c["key"]

    rows = []
    for c in cards:
        synth, dupe, lv_max, lv_cost = ECON[c["rarity"]]
        i18n = (
            '{"zh-TW":"' + esc(c["tw"]) + '","en":"' + esc(c["en"]) + '"}'
        )
        rows.append(
            f"  ('{c['key']}', '{esc(c['name'])}',\n"
            f"   '{i18n}'::jsonb,\n"
            f"   '{c['rarity']}', {synth}, {dupe},\n"
            f"   {lv_max}, {lv_cost}, {c['sort']}),"
        )
    rows[-1] = rows[-1].rstrip(",")

    head = [
        "-- 0538_xiyou_108.sql — 西游·取经路 扩编：60 → 108 神魔卡牌 + 奖池重算",
        "--",
        "-- 在 0536 既有 60 张基础上新增 48 张（xiyou-061 … xiyou-108），",
        "-- 分层对齐水浒 0533：LR3 / UR6 / SSR12 / SR30 / R57 = 108。",
        "-- 新增仅 SR 12、R 36；LR/UR/SSR 头部三档沿用 0536 不动。",
        "-- 奖池按系列当前全量（108 张）重算档内均分，覆盖 0536 按 60 张",
        "-- 算出的旧权重；安慰档 miss 10、shard 12 不变。",
        "-- 幂等：新卡 ON CONFLICT DO NOTHING；奖池行先 DELETE 再重建。",
        "",
        "BEGIN;",
        "",
        "-- ── 1) 新增 48 张卡牌 ─────────────────────────────────────────",
        "INSERT INTO gacha_cards",
        "    (key, name, name_i18n, rarity, series_kind, series_value,",
        "     synth_shards, dupe_shards, lv_max, lv_cost_each,",
        "     lv_gain, enabled, sort)",
        "SELECT v.key, v.name, v.name_i18n, v.rarity, 'gacha_series',",
        "       (SELECT id FROM gacha_series WHERE key = 'xiyou-60'),",
        "       v.synth, v.dupe, v.lv_max, v.lv_cost, 0.500, true, v.sort",
        "FROM (VALUES",
    ]

    pool = [
        "",
        ") AS v(key, name, name_i18n, rarity,",
        "          synth, dupe, lv_max, lv_cost, sort)",
        "ON CONFLICT (key) DO NOTHING;",
        "",
        "-- ── 2) 奖池重算：按系列全量 108 张档内均分 ────────────────────",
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

    # Path.write_text 无 newline 形参（join 已是 \n，二进制写法定死 LF）
    with open(SQL_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(head + rows + pool))
    print(f"written {len(cards)} cards -> {SQL_FILE}")
    print("rarity:", dict(rar))


if __name__ == "__main__":
    main()
