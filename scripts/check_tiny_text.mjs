/**
 * 正文字号门禁（UI/UX 审查 2026-11-13 新增）。
 *
 * skill ui-ux-pro-max / quick-reference.md 与项目自身审计均把
 * <12px 正文列为反模式（亮色主题下 --text-fainter 2.17:1 更不可读）。
 * 本门禁统计 tsx 的 text-[9|10|10.5|11px] 与 CSS 的
 * font-size: 9|10|10.5|11px，登记 baseline 只许减不许增。
 *
 * 2026-12-19 两处修正（px→rem 字号批次）：
 *  ① 认 rem 写法。全站字号从 px 转成 rem（÷16）后，`font-size: 11px`
 *     变成 `font-size: 0.6875rem`，原正则一个都数不到——门禁等于被弄瞎
 *     （实测 245 → 0，且照旧报 OK）。现在 px 与 rem 都认：rem 值 ×16 后
 *     落在 9 / 10 / 10.5 / 11 即计。**新增小字不管写 px 还是 rem 都拦**。
 *  ② tsx 与 css 分项比较。原逻辑只比总数：基线登记时（11-13）tsx 246 /
 *     css 0，此后 tsx 的小字被逐步清掉、css 侧（抽卡舞台、游戏转盘等
 *     新功能）新增了 159 处，总数 159 < 245 一直报 OK——一项的减少掩盖了
 *     另一项的增加。现在各项只和自己的基线比。
 *
 * 用法：node scripts/check_tiny_text.mjs [--update]
 * 退出码：0=未恶化 1=增多   baseline: tiny_text_baseline.json
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { globCompat as globSync } from "./lib/glob_compat.mjs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASELINE = path.resolve(import.meta.dirname, "tiny_text_baseline.json");
const UPDATE = process.argv.includes("--update");
const tsx = globSync(
  "apps/web/{app,components,lib}/**/*.tsx",
  { cwd: ROOT },
).sort();
const css = globSync("apps/web/app/**/*.css", { cwd: ROOT }).sort();

/** rem 值按根字号 16px 换算成 px（与 px→rem 转换器的基准一致）。 */
const REM_BASE = 16;
const isTiny = (value, unit) => {
  const px = unit === "rem" ? value * REM_BASE : value;
  return TINY_SIZES.has(Math.round(px * 100) / 100);
};
const TINY_SIZES = new Set([9, 10, 10.5, 11]);
const TSX_RE = /text-\[(\d*\.?\d+)(px|rem)\]/g;
const CSS_RE = /font-size:\s*(\d*\.?\d+)(px|rem)/g;

const count = (files, re) => {
  let n = 0;
  for (const rel of files) {
    const s = readFileSync(path.join(ROOT, rel), "utf8");
    for (const m of s.matchAll(re)) {
      if (isTiny(Number(m[1]), m[2])) n++;
    }
  }
  return n;
};
const tsxCount = count(tsx, TSX_RE);
const cssCount = count(css, CSS_RE);
const total = tsxCount + cssCount;
const prev = existsSync(BASELINE)
  ? JSON.parse(readFileSync(BASELINE, "utf8"))
  : null;

console.log("== <12px 正文字号 ==");
console.log("  tsx " + tsxCount + " 处 / css " + cssCount + " 处 / 合计 " +
  total);
let exitCode = 0;
if (prev) {
  // 分项比较：缺键的旧基线回退到「只比总数」，不因格式老而误报
  const perItem = prev.tsx != null && prev.css != null;
  const checks = perItem
    ? [["tsx", tsxCount, prev.tsx], ["css", cssCount, prev.css]]
    : [["合计", total, prev.total ?? 0]];
  for (const [name, now, before] of checks) {
    if (now > before) {
      exitCode = 1;
      console.error("  FAIL：" + name + " " + now + " > 基线 " + before +
        "（新增 " + (now - before) + " 处）");
    }
  }
  if (exitCode === 0) {
    console.log("  OK：未恶化（基线 tsx " + prev.tsx + " / css " + prev.css +
      "）");
  } else {
    console.error("  → 小字请提到 12px 及以上（rem 写法即 0.75rem）");
  }
} else {
  console.log("  首次运行：请确认数值后用 --update 登记基线");
}

if (UPDATE) {
  writeFileSync(
    BASELINE,
    JSON.stringify({ total, tsx: tsxCount, css: cssCount }, null, 2) + "\n",
  );
  console.log("\nbaseline 已更新 -> scripts/tiny_text_baseline.json");
}
process.exit(exitCode);
