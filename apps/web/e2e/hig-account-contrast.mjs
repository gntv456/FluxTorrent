/** 本地渲染抽样：透明化字形后截背景，按原文字颜色与实测背景计算对比度。 */
import { chromium } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const base = new URL(process.env.E2E_BASE_URL);
if (!["localhost", "127.0.0.1"].includes(base.hostname)) {
  throw Error("local only");
}
const out = resolve("../../_shots/hig-account");
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.E2E_CHANNEL ?? "msedge",
});
const rows = [];
const paths = ["login", "register", "forgot", "reset", "email-verify",
  "apply", "self-unban"];

function regions() {
  const root = document.querySelector(".bz-login-canvas");
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const result = [];
  const range = document.createRange();
  for (let node; (node = texts.nextNode());) {
    const el = node.parentElement;
    if (!node.textContent.trim() || !el.checkVisibility()) continue;
    const style = getComputedStyle(el);
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      const x = Math.floor(rect.left + rect.width / 2);
      const y = Math.floor(rect.top + rect.height / 2);
      if (rect.width < 4 || rect.height < 8 ||
        !el.contains(document.elementFromPoint(x, y))) continue;
      const size = parseFloat(style.fontSize);
      const bold = parseFloat(style.fontWeight) >= 700;
      result.push({
        x, y, color: style.color, size, tag: el.localName,
        className: el.className, min: size >= 24 || (bold && size >= 18.67)
          ? 3 : 4.5,
      });
    }
  }
  return result;
}

async function compare({ rects, data }) {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes]));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const luminance = rgb => {
    const [r, g, b] = rgb.map(n => n / 255).map(v => v <= 0.04045
      ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const sample = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
  const output = rects.map(({ x, y, color, ...other }) => {
    const background = sample(x, y);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
    const foreground = sample(x, y);
    const a = luminance(background);
    const b = luminance(foreground);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    return { ...other, x, y, foreground, background,
      ratio: +ratio.toFixed(3), pass: ratio >= other.min };
  });
  bitmap.close();
  return output;
}

try {
  for (const theme of ["brand", "brand-night"]) {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 900 }, reducedMotion: "reduce",
        serviceWorkers: "block", locale: "zh-CN",
      });
      await page.context().addCookies([
        { name: "flux.locale", value: "zh-CN", url: base.origin },
      ]);
      await page.addInitScript(t =>
        localStorage.setItem("flux-theme", t), theme);
      for (const name of paths) {
        const profile = page.waitForResponse(r =>
          new URL(r.url()).pathname === "/api/v1/site-profile");
        await page.goto(new URL(`/${name}`, base).href);
        await (await profile).finished();
        await page.locator(".bz-login-card h1").waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(t =>
          document.documentElement.dataset.theme === t, theme);
        await page.waitForTimeout(350);
        const rects = await page.evaluate(regions);
        await page.addStyleTag({
          content: `main * { -webkit-text-fill-color: transparent !important;
            text-shadow: none !important }`,
        });
        const data = (await page.screenshot()).toString("base64");
        const samples = await page.evaluate(compare, { rects, data });
        if (!samples.length) throw Error(`No samples: ${name} ${width}`);
        rows.push({ name, theme, width, samples });
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
const all = rows.flatMap(r => r.samples);
const bad = all.filter(s => !s.pass);
await writeFile(`${out}/rendered-contrast.json`, JSON.stringify(rows, null, 2));
console.log({ visits: rows.length, samples: all.length, failures: bad.length,
  minimum: Math.min(...all.map(s => s.ratio)) });
if (bad.length) process.exitCode = 1;
