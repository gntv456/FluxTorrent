#!/usr/bin/env python3
"""读 pixhost-map.json 生成 0537 卡面外链回填迁移。

映射：design/gacha/xiyou-60/pixhost-map.json
产物：apps/api/migrations/0537_xiyou_art.sql
幂等：重复执行仅把同一外链写回，不改动卡牌其他字段。
"""
import json
from pathlib import Path

ROOT = Path(r"D:\FluxTorrent")
MAP_FILE = ROOT / "design" / "gacha" / "xiyou-60" / "pixhost-map.json"
SQL_FILE = ROOT / "apps" / "api" / "migrations" / "0537_xiyou_art.sql"


def main() -> None:
    mapping = json.loads(MAP_FILE.read_text(encoding="utf-8"))
    keys = sorted(mapping)
    assert len(keys) == 60, f"expected 60, got {len(keys)}"

    head = [
        "-- 0537_xiyou_art.sql — 西游·取经路 60 神魔卡面原画回填（图床外链）",
        "--",
        "-- 卡面原画托管于 pixhost 图床，art_asset 存 t3.pixhost.to 缩略图直链",
        "-- （约 260KB/张；原图 4MB+/张只留映射表，卡册整页 60 张不吃 250MB）；",
        "-- 上传记录与 show/th/原图直链留档 design/gacha/xiyou-60/pixhost-map.json。",
        "-- 与 0536 卡牌种子一一对应（key 即 xiyou-001 … xiyou-060）。",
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
