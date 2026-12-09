/**
 * 主题令牌的「级联生效值」读取（2026-12-09）。
 *
 * 背景：`[data-theme="brand"]` 块在 base.css 与 theme-tide.css 里各有一份，
 * globals.css 的 @import 顺序是 base → tide，**后者 79 个令牌覆盖前者**。
 * check_light_contrast / check_dark_contrast 原先只读 base.css，量的是一套
 * 运行时用不到的值——`--warning` 就是这么「门禁 4.98 全绿、线上 3.70」
 * 的。本模块按真实导入顺序做同选择器合并，让门禁量到用户实际看到的色。
 *
 * 只认 6 位 hex 的解析口径不变（由调用方的 resolve 负责）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const STYLES = path.join(ROOT, "apps/web/app/styles");

/** globals.css 里按顺序的本地 @import（与浏览器加载顺序一致） */
function importedStyleFiles() {
  const globals = readFileSync(
    path.join(ROOT, "apps/web/app/globals.css"),
    "utf8",
  );
  const files = [];
  for (const m of globals.matchAll(/@import\s+"(.+?)"/g)) {
    const rel = m[1];
    // 只跟 styles/ 下的本地文件；public/ 下的按需主题（山海经）与门禁口径无关
    if (!rel.startsWith("./styles/")) continue;
    files.push(rel.slice("./styles/".length));
  }
  return files;
}

/** 某文件里所有匹配 `selector {` 的块（同选择器可出现多次，按出现顺序） */
function blocksIn(css, selector) {
  const out = [];
  let i = 0;
  for (;;) {
    const start = css.indexOf(selector, i);
    if (start < 0) break;
    const body = css.slice(start, css.indexOf("}", start));
    const vars = {};
    for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      vars[m[1]] = m[2].trim();
    }
    out.push(vars);
    i = start + selector.length;
  }
  return out;
}

/**
 * 按导入顺序合并后的选择器变量表：后出现的文件覆盖先出现的。
 * 未被任何文件改写的键保持 base.css 的值。
 */
export function cascadeVars(selector) {
  const merged = {};
  for (const file of importedStyleFiles()) {
    let css;
    try {
      css = readFileSync(path.join(STYLES, file), "utf8");
    } catch {
      continue; // 注释掉的 import 或不存在的文件
    }
    for (const vars of blocksIn(css, selector)) Object.assign(merged, vars);
  }
  if (Object.keys(merged).length === 0)
    throw new Error("block not found: " + selector);
  return merged;
}
