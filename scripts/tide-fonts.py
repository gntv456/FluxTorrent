"""TIDE 字体自托管：拉取 Google Fonts 的 CSS（含 unicode-range 分片），
把其中所有 woff2 下载到 apps/web/public/fonts/，并把 CSS 里的 URL 改写为本地路径。
浏览器仍按需只下载「渲染到对应字符」的分片，所以首访体积不变，但彻底摆脱外网依赖。"""

import pathlib
import re
import urllib.request

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)
OUT_DIR = pathlib.Path(__file__).resolve().parents[1] / "apps/web/public/fonts"
CSS_OUT = pathlib.Path(__file__).resolve().parents[1] / "apps/web/app/styles/fonts-tide.css"

# 实际用到的字重：display 可变 400..700 + mono 400/500。
# Noto Serif SC 已整体退出自托管（2026-12-10）：11f80679 删了 400 分片却
#   没重新生成本 CSS，101 条 700 声明留在仓里指向已删文件 = 每页 101 个
#   404。实测补回 700 分片的代价是全站每页多下 100~400KB（品牌名与
#   sr-only 标题在 400 字重也会命中 700 面），换来的只是十来个小标题的
#   衬线观感——中文衬线一律走系统字体栈，故从 FAMILIES 摘除。
#   若要恢复：加回 ("Noto+Serif+SC:wght@700", "notoserifsc") 重跑，并先
#   确认主题字体栈里的消费面与体积代价。
# ⚠️ 重跑会按 Google Fonts 当日分片表重写全部三族的声明与文件名，并下载
#   缺失分片——不要用「重跑」来验证小改动，diff 会波及另外两族。
FAMILIES = [
    ("Bricolage+Grotesque:opsz,wght@12..96,400..700", "bricolage"),
    ("IBM+Plex+Mono:wght@400;500", "plexmono"),
]


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    blocks: list[str] = []
    total_files = 0
    total_bytes = 0

    for spec, slug in FAMILIES:
        css_url = (
            f"https://fonts.googleapis.com/css2?family={spec}&display=swap"
        )
        css = fetch(css_url).decode("utf-8")
        urls = sorted(set(re.findall(r"url\((https://[^)]+\.woff2)\)", css)))
        print(f"[{slug}] CSS 分片数 = {len(urls)}", flush=True)

        mapping: dict[str, str] = {}
        for i, full in enumerate(urls, 1):
            name = f"{slug}-{full.rsplit('/', 1)[-1]}"
            dest = OUT_DIR / name
            if not dest.exists():
                data = fetch(full)
                dest.write_bytes(data)
                total_bytes += len(data)
            mapping[full] = name
            total_files += 1
            if i % 25 == 0:
                print(f"  ...{i}/{len(urls)}", flush=True)

        for full, name in mapping.items():
            css = css.replace(full, f"/fonts/{name}")
        blocks.append(f"/* ===== {slug}（自托管分片）===== */\n{css.strip()}\n")

    header = (
        "/* TIDE 字体自托管（由 scripts/tide-fonts.py 生成，勿手改）\n"
        "   来源：Google Fonts（Bricolage Grotesque / IBM Plex Mono）\n"
        "   说明：保留原始 unicode-range 分片，浏览器按需加载；文件在 public/fonts/。\n"
        "   Noto Serif SC 不自托管：11f80679 已删其全部分片，中文衬线走系统字体栈\n"
        "   （ Songti SC / Source Han Serif SC / SimSun ），本文件不再声明该族——\n"
        "   声明而不带文件 = 每页 101 个 404。\n"
        "   更新方式：改 scripts/tide-fonts.py 的 FAMILIES 后重跑。 */\n\n"
    )
    CSS_OUT.write_text(header + "\n".join(blocks), encoding="utf-8")
    mb = total_bytes / 1024 / 1024
    print(f"\n完成：{total_files} 个文件，本轮新增下载 {mb:.2f} MB", flush=True)
    print(f"CSS 写入 {CSS_OUT}", flush=True)


if __name__ == "__main__":
    main()
