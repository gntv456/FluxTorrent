// 日文覆盖率（按**顶层段**）。
// 用法：node scripts/ja_coverage.mjs   （exit 1 = 有整段缺失）
//
// ⚠ 局限（2026-12-13）：本脚本只比段名。段在、段内的键缺，这里看不见——日文
// 曾因此缺 400 多个键却一直报「≈100%」。键级覆盖由单测守：
//   apps/web/tests/dict-key-coverage.test.ts（缺键棘轮 + 占位符一致性）
// 要看键级数字，跑那一个测试文件；本脚本只回答「哪些整段还没开始翻」。
//
// 段的三种写法都算：`name: {`、简写 `name: 常量,`、对象属性简写 `name,`
// （简体的 security2fa 就是先定义同名常量再 `security2fa,` 挂进字典）。
// 旧版只认第一种，于是简体里简写定义的段没被数进去，日文对应的段反被报成 extra。
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "apps", "web", "i18n");
const read = (f) => readFileSync(path.join(root, f), "utf8");
const SEG_PATTERNS = [
  // name: {
  /^ {2}([A-Za-z][A-Za-z0-9_]*)\s*:\s*\{\s*$/gm,
  // name: 常量,      （name: { 换行写之外的简写）
  /^ {2}([A-Za-z]\w*)\s*:\s*[A-Za-z_$][\w$]*\s*,\s*$/gm,
  // name,            （对象属性简写）
  /^ {2}([A-Za-z][A-Za-z0-9_]*)\s*,\s*$/gm,
];
const segs = (src) => {
  const out = new Set();
  for (const re of SEG_PATTERNS) {
    for (const m of src.matchAll(re)) out.add(m[1]);
  }
  return out;
};

const zh = segs(read("zh-CN.ts"));
const jaSrc =
  read("ja.ts") +
  Array.from({ length: 8 }, (_, i) => "ja-part-" + (i + 1) + ".ts")
    .filter((f) => existsSync(path.join(root, f)))
    .map(read)
    .join("\n");
const ja = segs(jaSrc);
const missing = [...zh].filter((k) => !ja.has(k));
const extra = [...ja].filter((k) => !zh.has(k));
console.log(
  "JA_COVERAGE",
  JSON.stringify({
    zhSegments: zh.size,
    jaSegments: ja.size,
    coverage: Math.round((ja.size / zh.size) * 1000) / 10,
    missing,
    extra,
  }),
);
if (extra.length) {
  console.error(
    `ja 有 ${extra.length} 个简体没有的段（${extra.join(", ")}）：` +
      "多半是改名后留下的孤儿段",
  );
}
if (missing.length) process.exitCode = 1;
