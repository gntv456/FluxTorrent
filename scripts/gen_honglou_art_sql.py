#!/usr/bin/env python3
"""读 pixhost-map.json 生成 0562 红楼 108 卡面外链回填迁移。

映射：design/gacha/honglou-108/pixhost-map.json
产物：apps/api/migrations/0562_honglou_art.sql
art_asset 存 t3.pixhost.to 缩略图直链；与 0537/0550 西游同口径。
幂等：重复执行仅把同一外链写回，不改动卡牌其他字段。
"""
import json
from pathlib import Path

ROOT = Path(r"D:\FluxTorrent")
MAP_FILE = ROOT / "design" / "gacha" / "honglou-108" / "pixhost-map.json"
SQL_FILE = ROOT / "apps" / "api" / "migrations" / "0562_honglou_art.sql"


def main() -> None:
    mapping = json.loads(MAP_FILE.read_text(encoding="utf-8"))
    keys = sorted(mapping)
    assert len(keys) == 108, f"expected 108, got {len(keys)}"

    head = [
        "-- 0562_honglou_art.sql — 红楼梦·金陵全谱 108 卡面原画回填（图床外链）",
        "--",
        "-- 卡面原画托管于 pixhost 图床，art_asset 存 t3.pixhost.to 缩略图直链",
        "-- （约 260KB/张；原图只留映射表，卡册整页 108 张不吃带宽）；",
        "-- 上传记录与 show/th/原图直链留档 design/gacha/honglou-108/pixhost-map.json。",
        "-- 与 0558 卡牌种子一一对应（key 即 honglou-001 … honglou-108）。",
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
