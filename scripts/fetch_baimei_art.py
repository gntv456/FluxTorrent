#!/usr/bin/env python3
"""按 art-manifest.json 下载百美千娇卡面到 design 归档与 public 运行时目录。

- 兼容 PNG 与 JPEG 输入；JPEG 经 PIL 统一转存为 PNG 归档；
- PNG 校验 chunk 完整（IEND 结尾），损坏不落盘；
- 已存在且完整的文件跳过（断点续传）；
- 下载成功后双向复制到 design/art 与 public/gacha/baimei-108。
"""
import io
import json
import struct
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(r"D:\FluxTorrent")
DESIGN_DIR = ROOT / "design" / "gacha" / "baimei-108" / "art"
PUBLIC_DIR = ROOT / "apps" / "web" / "public" / "gacha" / "baimei-108"
MANIFEST = ROOT / "design" / "gacha" / "baimei-108" / "art-manifest.json"


def png_ok(data: bytes) -> bool:
    if len(data) < 8 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return False
    i = 8
    while i < len(data):
        if i + 12 > len(data):
            return False
        ln = struct.unpack(">I", data[i:i + 4])[0]
        if i + 12 + ln > len(data):
            return False
        i += 12 + ln
    return data[-8:-4] == b"IEND"


def detect(data: bytes):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png" if png_ok(data) else None
    if data[:3] == b"\xff\xd8\xff" and data[-2:] == b"\xff\xd9":
        return "jpeg"
    return None


def save_png(data: bytes, kind: str, dest: Path) -> None:
    if kind == "png":
        dest.write_bytes(data)
    else:
        img = Image.open(io.BytesIO(data)).convert("RGB")
        img.save(dest, "PNG")


def main() -> None:
    DESIGN_DIR.mkdir(parents=True, exist_ok=True)
    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    ok, fail = 0, []

    for key, item in sorted(manifest.items()):
        fname = item["file"]
        dest_d = DESIGN_DIR / fname
        dest_p = PUBLIC_DIR / fname
        if dest_d.exists() and png_ok(dest_d.read_bytes()):
            ok += 1
            continue
        uri = item["uri"]
        try:
            req = urllib.request.Request(
                uri, headers={"User-Agent": "FluxTorrent-gacha/1.0"}
            )
            with urllib.request.urlopen(req, timeout=180) as resp:
                data = resp.read()
            kind = detect(data)
            if kind is None:
                raise ValueError("image incomplete / unsupported format")
            save_png(data, kind, dest_d)
            save_png(dest_d.read_bytes(), "png", dest_p)
            ok += 1
            print(f"OK {key} {fname} {len(data)}B ({kind})", flush=True)
        except Exception as e:  # noqa: BLE001
            fail.append((key, str(e)))
            print(f"FAIL {key}: {e}", flush=True)

    print(f"\nDONE ok={ok} fail={len(fail)}")
    for k, e in fail:
        print(f"  FAIL {k}: {e}")


if __name__ == "__main__":
    main()


