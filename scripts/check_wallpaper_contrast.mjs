/**
 * 壁纸壳垫门禁（2026-12-22）。
 *
 * 守什么：站长可配任意站点壁纸（纯黑 ~ 纯白、透明度 0~100）。内容壳 .site-shell 的
 * 垫层强度是写在元素上的 calc()——
 *     --content-scrim:
 *       calc(1 - var(--bg-k, k) / max(var(--bg-w, k), var(--bg-k, k)))
 * （base.css；--bg-w = 壁纸不透明度，--bg-k = 透出上限，0584 起可按站调）。
 * 透过壳的壁纸有效量因此恒等于 min(w, k)。门禁按默认 k 校验；调高站点自担余量。
 * 这条公式「读 :root 令牌」的门禁看不到（check_*_contrast 只量静态配对），此前只有
 * 本地一次性核算，没有进仓库的闸。
 *
 * 关系（k=3.5% 实算）：壁纸最多吃掉 0.61 的对比度；净底 ≥ 5.1 才能在极端壁纸下
 * 保住 4.5。净底压在 4.5 线上的配对，任何非零壁纸都会压破（k 降到 0.5% 仍有 2 组，
 * 而那等于壁纸看不见）——所以守的不是「所有 ≥4.5 的配对」，而是两件事：
 *
 *   ① 硬门槛：净底 ≥ SAFE 的配对，极端壁纸（纯黑 / 纯白 × 透明度 5~100）下仍 ≥ AA。
 *      k 或 SAFE 任一改动使这条不成立即红。
 *   ② 余量债棘轮：净底在 [AA, SAFE) 的配对记为债（无壁纸达标、极端壁纸下可能不足），
 *      按「字 × 底」归并后的数量只许减不许增
 *      （基线 scripts/wallpaper_contrast_baseline.json）。
 *
 * 口径：
 * - 只管净底本来达标（≥ AA）的配对——净底不足的归 check_light/dark_contrast，
 *   不重复报。
 * - k 从 base.css 解析，不写死；解析不到即红。
 * - 令牌真值取 scripts/theme_tokens.json（export_theme_tokens.mjs 用真实浏览器导出；
 *   纯解析 CSS 做不到：淡彩档表面是派生值、部分文字位是 color-mix）。表头带源指纹，
 *   主题源文件变了而表没重导 → 红。
 *
 * 用法：node scripts/check_wallpaper_contrast.mjs [--verbose] [--update-baseline]
 *   退出码：0 通过 / 1 硬门槛不过、债扩大或表过期。
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  BGS,
  FGS,
  PAIRS,
  ROOT,
  sourceFingerprint,
} from "./theme_tokens_source.mjs";

const VERBOSE = process.argv.includes("--verbose");
const UPDATE = process.argv.includes("--update-baseline");
const BASELINE = path.join(ROOT, "scripts/wallpaper_contrast_baseline.json");
const AA = 4.5;
// 净底安全线：k 决定的最大损失（见头注）+ AA。k 改了这里要跟着核。
const SAFE = 5.1;

// ---- 解析壳垫公式里的 k --------------------------------------------------
const baseCss = readFileSync(
  path.join(ROOT, "apps/web/app/styles/base.css"),
  "utf8",
);
// 公式里默认 k 出现三次：分子 var 回退、max 的 --bg-w 回退、max 下限 var 回退
// ——三处必须一致（0584 起 k 是 --bg-k 的回退值，站点可经设置调高）。
// 用 new RegExp 显式拼接，不跨行写两个相邻的正则字面量（ASI 会把它们拆成两条语句）。
const SCRIM_RE = new RegExp(
  "--content-scrim:\\s*calc\\(\\s*1\\s*-\\s*" +
    "var\\(--bg-k\\s*,\\s*([\\d.]+)\\s*\\)\\s*/\\s*" +
    "max\\(\\s*var\\(--bg-w\\s*,\\s*([\\d.]+)\\s*\\)" +
    "\\s*,\\s*var\\(--bg-k\\s*,\\s*([\\d.]+)\\s*\\)\\s*\\)\\s*\\)",
);
const m = baseCss.match(SCRIM_RE);
if (!m || !(m[1] === m[2] && m[2] === m[3])) {
  console.error(
    "FAIL：base.css 里读不到壳垫公式 " +
      "`calc(1 - var(--bg-k, k) / max(var(--bg-w, k), var(--bg-k, k)))`" +
      "（或三处默认 k 不一致）。公式改了请同步更新本门禁。",
  );
  process.exit(1);
}
const K = Number(m[1]);

// ---- 颜色 ----------------------------------------------------------------
function parseC(s) {
  if (typeof s !== "string") return null;
  let x = s.match(
    /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/,
  );
  if (x) return [+x[1], +x[2], +x[3], x[4] === undefined ? 1 : +x[4]];
  // 浏览器把 color-mix() / 派生色序列化成 color(srgb r g b / a)，分量是 0~1 小数
  // （淡彩 26 档的表面色全是这个形态；只认 rgba() 会让这 26 档整个读不出来）
  x = s.match(
    /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/,
  );
  if (x) {
    return [x[1] * 255, x[2] * 255, x[3] * 255, x[4] === undefined ? 1 : +x[4]];
  }
  x = s.match(/^#([0-9a-f]{6})$/i);
  if (x) {
    return [0, 2, 4].map((i) => parseInt(x[1].slice(i, i + 2), 16)).concat(1);
  }
  return null;
}
const lin = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const L = (p) => 0.2126 * lin(p[0]) + 0.7152 * lin(p[1]) + 0.0722 * lin(p[2]);
const R = (p, q) =>
  (Math.max(L(p), L(q)) + 0.05) / (Math.min(L(p), L(q)) + 0.05);
const over = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3]));

// ---- 令牌表 --------------------------------------------------------------
// --table <路径>：换一份表跑（只用于「改前 / 改后」对比）。换了表就不校验指纹
//   （那份表的指纹必然对不上当前源）、也不碰基线——它只是对照，不能当门禁结果。
const TABLE_ARG = process.argv.indexOf("--table");
const TABLE = TABLE_ARG >= 0
  ? process.argv[TABLE_ARG + 1]
  : path.join(ROOT, "scripts/theme_tokens.json");
const COMPARE = TABLE_ARG >= 0;
const table = JSON.parse(readFileSync(TABLE, "utf8"));
const fp = sourceFingerprint();
if (!COMPARE && table._fingerprint !== fp) {
  console.error(
    `FAIL：scripts/theme_tokens.json 已过期（表 ${table._fingerprint} ≠ 源 ${fp}）。
主题源文件改过，请重导（在 apps/web 下）：
  E2E_BASE_URL=<本地 web 地址> node ../../scripts/export_theme_tokens.mjs`,
  );
  process.exit(1);
}
if (COMPARE) {
  console.log(`（对照模式：表 ${TABLE}，不校验指纹、不碰基线）`);
  if (UPDATE) {
    console.error("FAIL：--table 与 --update-baseline 不能同时用");
    process.exit(1);
  }
}

// 配对清单在 theme_tokens_source.mjs（FGS × BGS 全交叉 + PAIRS 专用配对）。
// 底带 alpha 时先压在 surface-card 上，card 再压在 surface-page 上。
const WALLS = [["黑", [0, 0, 0]], ["白", [255, 255, 255]]];
const WS = [];
for (let w = 5; w <= 100; w += 5) WS.push(w);

let checked = 0;
const hard = []; // 硬门槛不过
const debt = new Map(); // 余量债：`字 压 底` → { themes, worst }
let worstSafe = { r: 99 };
const themesSeen = [];
for (const [theme, tok] of Object.entries(table.themes)) {
  const undef = tok["--__none__"];
  const val = (t) => {
    const c = parseC(tok[t]);
    return c && tok[t] !== undef ? c : null;
  };
  const page = val("--surface-page");
  const card0 = val("--surface-card");
  if (!page) {
    hard.push({ theme, why: "surface-page 解析失败" });
    continue;
  }
  themesSeen.push(theme);
  const pageO = page[3] >= 0.999 ? page : over(page, [0, 0, 0]);
  const card = card0
    ? (card0[3] >= 0.999 ? card0 : over(card0, pageO))
    : pageO;
  const pairs = [];
  for (const f of FGS) for (const b of BGS) pairs.push([f, b]);
  for (const p of PAIRS) pairs.push(p);
  for (const [fk, bk] of pairs) {
    const fg = val(fk), bg = val(bk);
    if (!fg || !bg) continue;
    // 净底：壁纸 0 时的壳内底
    const net = bg[3] >= 0.999 ? bg : over(bg, card);
    const rn = R(fg, net);
    if (rn < AA) continue; // 净底本来就不达标：不是壁纸的责任
    let wMin = { r: 99 };
    for (const [wn, wall] of WALLS) {
      for (const w of WS) {
        // 垫 = 1 − k/w（w ≤ k 时垫 0）→ 壳内底 = 净底 × (1 − eff) + 壁纸 × eff
        const eff = Math.min(w / 100, K);
        const mixed = [0, 1, 2].map(
          (i) => net[i] * (1 - eff) + wall[i] * eff,
        );
        const r = R(fg, mixed);
        checked++;
        if (r < wMin.r) {
          wMin = { r, d: `${theme} ${fk} 压 ${bk} × ${wn}图 w=${w}` };
        }
      }
    }
    if (wMin.r >= AA) {
      if (rn >= SAFE && wMin.r < worstSafe.r) worstSafe = wMin;
      continue;
    }
    if (rn >= SAFE) {
      hard.push({
        theme, f: fk, b: bk, r: +wMin.r.toFixed(2), net: +rn.toFixed(2),
      });
    } else {
      const key = `${fk} 压 ${bk}`;
      const d = debt.get(key) || { themes: new Set(), worst: { r: 99 } };
      d.themes.add(theme);
      if (wMin.r < d.worst.r) d.worst = { ...wMin, theme };
      debt.set(key, d);
    }
  }
}

console.log(
  `壳垫 k=${(K * 100).toFixed(1)}%（解析自 base.css）；净底安全线 ${SAFE}；` +
    `令牌表指纹 ${fp}`,
);
console.log(
  `检查 ${checked} 组合（${themesSeen.length} 档 × 字/底配对 × 黑白图 × ` +
    `透明度 ${WS[0]}~${WS.at(-1)}）`,
);
let exitCode = 0;
if (hard.length) {
  exitCode = 1;
  console.error(
    `FAIL：硬门槛不过 ${hard.length} 组` +
      `（净底 ≥ ${SAFE} 却在极端壁纸下 < ${AA}）`,
  );
  const byPair = new Map();
  for (const x of hard) {
    const k = x.why ? `${x.theme}: ${x.why}` : `${x.f} 压 ${x.b}`;
    (byPair.get(k) || byPair.set(k, []).get(k)).push(x);
  }
  for (const [k, arr] of byPair) {
    const w = arr.reduce((a, x) => (!a || x.r < a.r ? x : a), null);
    console.error(`  最差 ${w.r.toFixed(2)}  ${arr.length} 档  ${k}`);
  }
} else {
  console.log(
    `硬门槛 OK：净底 ≥ ${SAFE} 的配对在极端壁纸下全部 ≥ ${AA}，` +
      `最差 ${worstSafe.r.toFixed(2)}（${worstSafe.d}）`,
  );
}

// 余量债棘轮
const debtList = [...debt.entries()]
  .map(([k, d]) => ({
    key: k,
    themes: d.themes.size,
    worst: d.worst.r,
    at: `${d.worst.theme}`,
  }))
  .sort((a, b) => a.key.localeCompare(b.key));
const nextBase = { k: K, safe: SAFE, debt: debtList.map((d) => d.key) };
const prev = COMPARE
  ? null // 对照模式不碰基线（见头注）
  : existsSync(BASELINE)
    ? JSON.parse(readFileSync(BASELINE, "utf8"))
    : null;
console.log(
  `余量债（净底 ${AA}~${SAFE}，极端壁纸下 < ${AA}）：${debtList.length} 个配对`,
);
if (debtList.length) {
  const w = debtList.reduce(
    (a, x) => (x.worst < a.worst ? x : a),
    debtList[0],
  );
  console.log(`  最差 ${w.worst.toFixed(2)} @ ${w.at}：${w.key}`);
}
if (prev && prev.k === K && prev.safe === SAFE) {
  const prevSet = new Set(prev.debt ?? []);
  const added = debtList.map((d) => d.key).filter((k) => !prevSet.has(k));
  if (added.length) {
    exitCode = 1;
    console.error(`FAIL：余量债扩大——新增 ${added.length} 个配对：`);
    for (const k of added) console.error(`    ${k}`);
  } else {
    const gone = [...prevSet].filter(
      (k) => !debtList.some((d) => d.key === k),
    );
    console.log(
      `  棘轮 OK：未比基线增多${gone.length ? `（清偿 ${gone.length} 个）` : ""}`,
    );
  }
} else if (prev) {
  console.log(
    `  基线的 k / 安全线与当前不一致（基线 k=${prev.k} safe=${prev.safe}）` +
      "——请核对后 --update-baseline",
  );
} else {
  console.log("  尚无基线——本次生成");
}
if (UPDATE) {
  writeFileSync(BASELINE, JSON.stringify(nextBase, null, 1) + "\n");
  console.log(
    `\nbaseline 已更新 -> scripts/wallpaper_contrast_baseline.json` +
      `（k=${K} safe=${SAFE} 债 ${debtList.length}）`,
  );
}
if (VERBOSE) {
  for (const d of debtList) {
    const n = String(d.themes).padStart(2);
    console.log(`  ${d.worst.toFixed(2)}  ${n} 档  ${d.key}`);
  }
}
process.exit(exitCode);
