/**
 * 主题令牌表的「源」（2026-12-22）：导出用的令牌清单、壁纸门禁的配对清单、源指纹。
 * 单独成模块，是因为 check_wallpaper_contrast.mjs 只要清单和指纹、不能带上导出脚本的
 * 浏览器副作用（那个脚本顶层就会起浏览器、要求本地 web 在跑）。
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
const STYLES = path.join(ROOT, "apps/web/app/styles");

const PASTEL = [
  "seablue", "sakura", "sprout", "summer", "dragon", "gold",
  "lilac", "bean-green", "cinnabar", "orange-pop", "calm-green",
  "blue-mood", "purple-you",
];

export const THEMES = [
  "brand",
  "brand-night",
  "shanhaijing",
  "shanhaijing-light",
  ...PASTEL.flatMap((t) => [t, t + "-night"]),
];

// ---- 令牌清单（导出用）----------------------------------------------------
// 通用文字位
export const FGS = [
  "--text-body", "--text-body-deep", "--text-heading", "--text-strong",
  "--text-muted", "--text-sub", "--text-faint", "--text-fainter",
  "--text-brand", "--link", "--sky-text", "--danger-text", "--success-text",
  "--warning-text", "--sun-text", "--indigo-text",
  "--tone-brand", "--tone-success", "--tone-warn", "--tone-danger",
];
// 通用底：表面 + 淡染 + 表头
export const BGS = [
  "--surface-page", "--surface-cloud", "--surface-card",
  "--surface-raised", "--surface-hover", "--surface-sunken",
  "--surface-cream",
  "--row-veil", "--row-veil-soft", "--row-veil-mist",
  "--sky-soft", "--tone-success-soft", "--mint-soft", "--sun-soft",
  "--tone-warn-soft", "--coral-soft", "--tone-danger-soft", "--indigo-soft",
  "--info-soft", "--muted-soft", "--head-a", "--head-b",
];
// 「压在某底上」专用字色（配对见 PAIRS）
const ON_FILL = [
  "--text-on-accent", "--tone-on-accent", "--accent-on", "--accent-contrast",
];
// 实心底
const FILLS = [
  "--accent-surface", "--accent-surface-strong",
  "--mint-surface", "--coral-surface", "--success-surface",
  "--warning-surface", "--sun-surface", "--indigo-surface",
  "--candy-surface", "--danger-surface", "--sky-surface",
  "--tone-brand-surface", "--tone-success-surface", "--tone-warn-surface",
  "--tone-danger-surface",
  "--content-tier-hd", "--content-tier-sd",
  "--tide-sea", "--tide-surf", "--tide-deep",
  "--head-a",
];
/** 专用字色 × 它唯一的底（实心底 / 题字底 / 中性徽章底 / 论坛胶囊） */
export const PAIRS = [
  ...ON_FILL.flatMap((f) => FILLS.map((b) => [f, b])),
  ["--on-sun", "--sun"],
  ["--on-dark", "--ink-fill"],
  ["--on-dark-muted", "--ilb-scrim"],
  ["--sc-solid", "--success"],
  ["--sc-solid", "--danger"],
  ["--sc-solid", "--indigo"],
  ["--tone-neutral-on", "--tone-neutral-surface"],
  ["--head-ink", "--head-a"],
  ["--gold-ink", "--gold"],
];

// ---- 导出清单 = 上面全部 + 其余文字位 + 哨兵 ------------------------------
const TEXT_EXTRA = [
  "--muted", "--ink", "--sky-deep", "--tone-neutral",
  "--success", "--warning", "--danger", "--sun", "--coral", "--mint",
  "--candy", "--indigo",
  "--compat-ink", "--compat-sub", "--compat-coral", "--compat-orange-dark",
  "--tide-text", "--tide-up", "--tide-down", "--tide-foam",
  "--on-sun", "--on-dark", "--on-dark-muted", "--hero-on", "--hero-on-muted",
  "--sc-solid", "--tone-neutral-on", "--head-ink", "--gold-ink", "--gold",
];
const BG_EXTRA = [
  "--tone-neutral-surface", "--accent", "--accent-strong",
  "--ink-fill", "--ilb-scrim",
];
/** 末尾是对照哨兵：未定义的令牌计算值会等于它 */
export const TOKENS = [
  ...new Set([...FGS, ...BGS, ...TEXT_EXTRA, ...BG_EXTRA, ...PAIRS.flat()]),
  "--__none__",
];

/** 递归列出目录下全部 .css（styles/pages/ 等子目录也是主题源） */
function cssFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...cssFiles(p));
    else if (e.name.endsWith(".css")) out.push(p);
  }
  return out;
}

/** 源指纹：任何主题源文件变了，令牌表就必须重导。
 *  ⚠ 必须先把路径归一成「仓库相对 + POSIX 分隔符」再排序：按绝对路径排序时
 *  Windows 的 `\`（0x5C）与 POSIX 的 `/`（0x2F）码位不同，同一批文件在两个平台上
 *  得到的顺序不一样，指纹也就不一样（CI 是 Linux，表在 Windows 上导出即红）。 */
export function sourceFingerprint() {
  const h = createHash("sha256");
  const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
  const files = [
    ...cssFiles(STYLES),
    path.join(ROOT, "apps/web/app/globals.css"),
    path.join(ROOT, "apps/web/public/theme-css/manifest.json"),
  ].map(rel).sort();
  for (const r of files) {
    h.update(r);
    // 与 git 一致：行尾归一成 LF 再算，CRLF / LF 检出得到同一个指纹
    h.update(readFileSync(path.join(ROOT, r), "utf8").replace(/\r\n/g, "\n"));
  }
  return h.digest("hex").slice(0, 16);
}
