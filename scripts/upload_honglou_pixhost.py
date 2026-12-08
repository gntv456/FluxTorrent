#!/usr/bin/env python3
"""把 honglou-108 卡牌 PNG 批量上传到 pixhost 图床，落原图直链映射。

- 接口：POST https://api.pixhost.to/images （multipart/form-data，无需 key）
- 直链推导：show_url `/show/<dir>/<file>` 换算为
  `https://img3.pixhost.to/images/<dir>/<file>`
- 断点续传：成功条目写入 pixhost-map.json，重跑跳过已有 direct_url 的卡。
- 重试：单张最多 3 次，指数退避；失败清单末尾汇总。
"""
import json
import time
import uuid
import urllib.request
from pathlib import Path

ROOT = Path(r"D:\FluxTorrent")
IMG_DIR = ROOT / "apps" / "web" / "public" / "gacha" / "honglou-108"
MAP_FILE = ROOT / "design" / "gacha" / "honglou-108" / "pixhost-map.json"
API = "https://api.pixhost.to/images"
DIRECT_HOST = "img3.pixhost.to"
TOTAL = 108


def build_multipart(fields, filename, data, ctype):
    boundary = "----Flux" + uuid.uuid4().hex
    body = b""
    for k, v in fields.items():
        body += (
            f"--{boundary}\r\n"
            f"Content-Disposition: form-data; name=\"{k}\"\r\n\r\n"
            f"{v}\r\n"
        ).encode("utf-8")
    body += (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"img\"; "
        f"filename=\"{filename}\"\r\nContent-Type: {ctype}\r\n\r\n"
    ).encode("utf-8")
    body += data + b"\r\n"
    body += f"--{boundary}--\r\n".encode("utf-8")
    return body, f"multipart/form-data; boundary={boundary}"


def upload(path: Path) -> dict:
    data = path.read_bytes()
    body, ct = build_multipart(
        {"content_type": "0", "max_th_size": "420"},
        path.name,
        data,
        "image/png",
    )
    req = urllib.request.Request(
        API,
        data=body,
        headers={
            "Accept": "application/json",
            "Content-Type": ct,
            "User-Agent": "FluxTorrent-gacha/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        return json.loads(resp.read().decode("utf-8"))


def direct_from_show(show_url: str) -> str:
    marker = "/show/"
    idx = show_url.index(marker)
    tail = show_url[idx + len(marker):]
    return f"https://{DIRECT_HOST}/images/{tail}"


def main() -> None:
    MAP_FILE.parent.mkdir(parents=True, exist_ok=True)
    mapping: dict = {}
    if MAP_FILE.exists():
        mapping = json.loads(MAP_FILE.read_text(encoding="utf-8"))

    files = sorted(IMG_DIR.glob("honglou-*.png"))
    ok = 0
    fail = []

    for i, path in enumerate(files, 1):
        key = path.stem  # honglou-001
        if key in mapping and mapping[key].get("direct_url"):
            ok += 1
            continue

        last_err = None
        for attempt in range(3):
            try:
                js = upload(path)
                show = js["show_url"]
                entry = {
                    "key": key,
                    "file": path.name,
                    "show_url": show,
                    "direct_url": direct_from_show(show),
                    "th_url": js.get("th_url"),
                    "size": js.get("size"),
                }
                mapping[key] = entry
                MAP_FILE.write_text(
                    json.dumps(mapping, ensure_ascii=False, indent=2),
                    encoding="utf-8",
                )
                ok += 1
                print(f"[{i:3d}/{TOTAL}] {key} OK {entry['direct_url']}",
                      flush=True)
                last_err = None
                break
            except Exception as e:  # noqa: BLE001 - 汇总失败后重跑
                last_err = f"{type(e).__name__}: {e}"
                print(
                    f"[{i:3d}/{TOTAL}] {key} "
                    f"attempt {attempt + 1} fail: {last_err}",
                    flush=True,
                )
                time.sleep(2 * (attempt + 1))

        if last_err:
            fail.append((key, last_err))
        time.sleep(0.8)

    print(f"\nDONE ok={ok} fail={len(fail)}")
    for k, e in fail:
        print(f"  FAIL {k}: {e}")


if __name__ == "__main__":
    main()

