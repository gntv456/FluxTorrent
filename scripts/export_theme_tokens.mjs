/**
 * 主题令牌真值表导出（2026-12-22，壁纸壳垫门禁的数据源）。
 *
 * 背景：`.site-shell` 的壳垫强度是写在元素上的 calc()（base.css
 * `--content-scrim: calc(1 - k / max(var(--bg-w), k))`），任何「读 :root 令牌」的
 * 静态门禁都看不到它——壁纸场景此前只有本地一次性核算（_scratch），没有进仓库的
 * 门禁。纯解析 CSS 也做不到：淡彩 26 档的表面色是派生值、部分文字位是 color-mix()。
 * 这里用真实浏览器把 30 档令牌解析成 rgb，落成 scripts/theme_tokens.json 交给
 * check_wallpaper_contrast.mjs 做算术。
 *
 * 表会过期：文件头记「源指纹」= 全部主题源文件内容的 sha256。门禁每次运行都重算
 * 指纹比对，不一致即红——改了任何主题 CSS 就必须重导，表不会悄悄失效。
 *
 * 前置：本地 web 在跑（生产构建；E2E_BASE_URL 指过去）。只读，不登录。
 * 用法：cd apps/web && E2E_BASE_URL=http://127.0.0.1:3000 \
 *         node ../../scripts/export_theme_tokens.mjs
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  ROOT,
  THEMES,
  TOKENS,
  sourceFingerprint,
} from "./theme_tokens_source.mjs";

// @playwright/test 是 apps/web 的依赖、不在仓库根；只有这个导出脚本用它
// （门禁本体 check_wallpaper_contrast.mjs 是纯算术，不依赖浏览器）。
const { chromium } = createRequire(
  path.join(ROOT, "apps/web/package.json"),
)("@playwright/test");

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = path.join(ROOT, "scripts/theme_tokens.json");

const browser = await chromium.launch({ headless: true, channel: "msedge" });
const out = {};
try {
  for (const theme of THEMES) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    await ctx.addInitScript((t) => {
      try { localStorage.setItem("flux-theme", t); } catch {}
    }, theme);
    const page = await ctx.newPage();
    await page.goto(BASE + "/faq", { waitUntil: "load", timeout: 90_000 });
    await page.waitForFunction(
      () => document.documentElement.getAttribute("data-theme"),
      null, { timeout: 30_000 },
    );
    await page.waitForTimeout(300);
    out[theme] = await page.evaluate((toks) => {
      const probe = document.createElement("span");
      probe.style.cssText =
        "position:absolute;visibility:hidden;pointer-events:none";
      document.body.appendChild(probe);
      const r = {};
      for (const t of toks) {
        // 必须带哨兵回退值：不带的话未定义令牌在计算值阶段会继承正文色，
        // 取值恰等于正文色的令牌（--ink 等）会被误判为未定义。
        probe.style.color = "";
        probe.style.color = `var(${t}, rgb(1, 2, 3))`;
        r[t] = getComputedStyle(probe).color;
      }
      probe.remove();
      return r;
    }, TOKENS);
    await ctx.close();
  }
} finally {
  await browser.close();
}

const table = { _fingerprint: sourceFingerprint(), _base: BASE, themes: out };
writeFileSync(OUT, JSON.stringify(table, null, 1) + "\n");
console.log(
  `已导出 ${Object.keys(out).length} 档 × ${TOKENS.length} 令牌` +
    ` → scripts/theme_tokens.json`,
);
console.log(`源指纹 ${table._fingerprint}（来自 ${BASE}）`);
