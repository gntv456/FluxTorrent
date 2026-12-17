// features/ 搬运执行器（模块化重组，2026-12-17 批）：读 scripts/features_map.json，
// 把登记的文件 git mv 到 apps/api/src/features/<模块>/，并把父 mod.rs 里的
// `mod x;` / `pub use x::*;` 换成从新位置再导出——路由器按裸名挂载
// （`.service(checkin)`），父 mod.rs 换导入来源后路由器零改动。
//
// 纪律：
//   · 只搬映射表登记的文件；表外的共享件一律不动；
//   · git mv 保留历史；不改任何文件内容（除父 mod.rs 的 mod/use 行）；
//   · 限定路径引用（crate::repo::bank::x 这类）不在本脚本改——它输出清单，
//     由人逐处判断（见 --report）；
//   · dry-run 缺省：不带 --apply 只打印将发生什么。
//
// 用法：node scripts/features_move.mjs [--batch batch1] [--apply] [--report]
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "apps", "api", "src");
const MAP = JSON.parse(readFileSync(path.join(ROOT, "scripts", "features_map.json"), "utf-8"));
const APPLY = process.argv.includes("--apply");
const REPORT = process.argv.includes("--report");
const batchArg = process.argv.indexOf("--batch");
const batch = batchArg > 0 ? process.argv[batchArg + 1] : "batch1";
const features = batch ? MAP[batch] : Object.keys(MAP.features);

const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf-8" }).trim();

/** glob → 实际文件列表（相对 SRC，正斜杠） */
function resolve(glob) {
  const dir = path.dirname(path.join(SRC, glob));
  const base = path.basename(glob);
  if (!base.includes("*")) return existsSync(path.join(SRC, glob)) ? [glob] : [];
  const re = new RegExp("^" + base.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
  return readdirSync(dir).filter((f) => re.test(f)).map((f) => path.posix.join(path.dirname(glob), f));
}

/** 目录型模块（有自己的 mod.rs + 子模块）：整目录平移，内部相对路径不变。
 *  键 = 源目录（相对 SRC），值 = feature 下的目标子目录。 */
const DIR_MODULES = {
  "gacha_http": "http",
  "gacha_math": "math",
  "domain/medal": "domain",
};

/** 按后缀约定决定目标子路径（相对 SRC，正斜杠） */
function dest(feature, rel) {
  const base = path.basename(rel);
  const dir = path.dirname(rel);
  // 1) 目录型模块：整目录平移
  for (const [srcDir, sub] of Object.entries(DIR_MODULES)) {
    if (dir === srcDir || dir.startsWith(srcDir + "/")) {
      return path.posix.join("features", feature, sub, rel.slice(srcDir.length + 1));
    }
  }
  // 2) 单文件 handler：*.http.rs / *_http/<x>.rs → features/<f>/http/<x>.rs
  if (/_http\/.*\.rs$/.test(rel) || /_http\.rs$/.test(rel)) {
    const inner = rel.replace(/^.*?_http\//, "").replace(/_http\.rs$/, "");
    return path.posix.join("features", feature, "http", inner || base);
  }
  // 3) 仓储 / 领域 / 根域单文件
  if (dir === "repo" || /_repo\.rs$/.test(base)) return path.posix.join("features", feature, "repo", base);
  if (dir.startsWith("domain")) return path.posix.join("features", feature, "domain", base);
  if (/^economy_[a-z_]+\.rs$/.test(rel) || /^economy\//.test(rel)) return path.posix.join("features", feature, "domain", base);
  return path.posix.join("features", feature, base);
}

const plan = [];
for (const feature of features) {
  const spec = MAP.features[feature];
  if (!spec) throw new Error(`映射表无 ${feature}`);
  for (const glob of spec.files) {
    const files = resolve(glob);
    if (files.length === 0) throw new Error(`glob 不匹配任何文件：${glob}`);
    for (const rel of files) plan.push({ feature, from: rel, to: dest(feature, rel) });
  }
}

// 目标冲突检查
const seen = new Map();
for (const p of plan) {
  if (seen.has(p.to)) throw new Error(`目标冲突：${p.from} 与 ${seen.get(p.to)} → ${p.to}`);
  seen.set(p.to, p.from);
}

if (!APPLY) {
  console.log(`[dry-run] 批次 ${batch}：${plan.length} 个文件`);
  for (const p of plan) console.log(`  ${p.from}  →  ${p.to}`);
  console.log("\n加 --apply 执行；--report 列出搬运后需手工处理的限定路径引用。");
}

if (REPORT || APPLY) {
  // 限定路径引用清单：这些 crate::a::b 写法在搬运后会断
  const movedModules = new Set(plan.map((p) => path.basename(p.from, ".rs")));
  const qualified = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "features") walk(full); continue; }
      if (!e.name.endsWith(".rs")) continue;
      const rel = path.relative(SRC, full).replace(/\\/g, "/");
      const text = readFileSync(full, "utf-8");
      for (const m of text.matchAll(/crate::((?:[a-z_0-9]+::)+[a-z_0-9*]+)/g)) {
        const segs = m[1].split("::");
        if (segs.some((s) => movedModules.has(s))) qualified.push(`${rel}: crate::${m[1]}`);
      }
    }
  };
  walk(SRC);
  console.log(`\n[report] 引用了被搬模块名的限定路径 ${qualified.length} 处（逐处判断是否需改）：`);
  for (const q of [...new Set(qualified)].sort()) console.log(`  ${q}`);
}

if (APPLY) {
  for (const p of plan) {
    const from = path.join(SRC, p.from);
    const to = path.join(SRC, p.to);
    mkdirSync(path.dirname(to), { recursive: true });
    git("mv", path.relative(ROOT, from).replace(/\\/g, "/"), path.relative(ROOT, to).replace(/\\/g, "/"));
    console.log(`moved ${p.from} → ${p.to}`);
  }
  writeFileSync(path.join(ROOT, "_scratch", `features_move_${batch}.json`), JSON.stringify(plan, null, 2));
  console.log(`\n已搬运 ${plan.length} 个文件；计划已存 _scratch/features_move_${batch}.json。`);
  console.log("下一步：改父 mod.rs 的 mod/use 行 → 跑 features_move_fixups（手工）→ 门禁基线重刷。");
}
