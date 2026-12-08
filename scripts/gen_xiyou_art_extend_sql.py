#!/usr/bin/env python3
"""读 pixhost-map.json 生成 0540 新 48 张卡面外链回填迁移。

映射：design/gacha/xiyou-60/pixhost-map.json
产物：apps/api/migrations/0540_xiyou_art_extend.sql
回填范围：xiyou-061 … xiyou-108（0539 扩展种子新增的 48 张）。
art_asset 存 t3.pixhost.to 缩略图直链；与 0537 原 60 张同口径。
幂等：重复执行仅把同一外链写回，不改动卡牌其他字段。
"""
import json
from pathlib import Path

ROOT = Path(r"D:\FluxTorrent")
MAP_FILE = ROOT / "design" / "gacha" / "xiyou-60" / "pixhost-map.json"
SQL_FILE = ROOT / "apps" / "api" / "migrations" / "0550_xiyou_art_extend.sql"
FIRST_NEW = "xiyou-061"


def main() -> None:
    mapping = json.loads(MAP_FILE.read_text(encoding="utf-8"))
    keys = sorted(k for k in mapping if k >= FIRST_NEW)
    assert len(keys) == 48, f"expected 48 new cards, got {len(keys)}"

    head = [
        "-- 0550_xiyou_art_extend.sql — 西游·取经路 扩展 48 张卡面原画回填（图床外链）",
        "--",
        "-- 回填 0539 扩展种子新增的 xiyou-061 … xiyou-108；口径同 0537：",
        "-- art_asset 存 t3.pixhost.to 缩略图直链（原图只留 pixhost-map.json）。",
        "-- 上传记录与 show/th/原图直链留档 design/gacha/xiyou-60/pixhost-map.json。",
        "-- 幂等：重复执行仅把同一外链写回，不改动卡牌其他字段。",
        "",
        "BEGIN;",
        "",
    ]
    rows = [
        f"UPDATE gacha_cards SET art_asset = '{mapping[k]['th_url']}' "
        f"WHERE key = '{k}';"
        for k in keys
    ]
    tail = ["", "COMMIT;", ""]
    with open(SQL_FILE, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(head + rows + tail))
    print(f"written {len(keys)} rows -> {SQL_FILE}")


if __name__ == "__main__":
    main()
