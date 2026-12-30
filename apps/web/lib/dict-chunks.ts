/** 字典懒 chunk 清单读取（postbuild 由 scripts/gen-dict-chunks.mjs 生成
 *  public/i18n/dict-chunks.json，gitignore 不入库）。进程内缓存一次；
 *  文件缺失（dev / 旧构建产物）返回 null——layout 的 preload 静默跳过，
 *  行为退化为「字典在 Provider 挂起时才发起 import()」的现状。
 *
 *  形状：{ 语言: [url, …] }。每种语言 1..n 个 chunk（主体 + 可能被拆出去的
 *  audit 共享块）——一个 <link rel="preload" href> 只能装一个 URL，所以
 *  这里返回数组、layout 逐个渲染。
 *  兼容旧清单的字符串值：生成脚本曾在内部用空格拼第二个 URL（见
 *  gen-dict-chunks.mjs 的说明），这里按空白切开并校验形态，不让坏值
 *  漏进 href。 */

let cache: Record<string, string | string[]> | null | undefined;

export function readDictChunk(locale: string): string[] | null {
  // next dev 的 chunk 名与生产构建不同，不能使用上次 build 留下的清单。
  if (process.env.NODE_ENV === "development") return null;
  if (cache === undefined) {
    try {
      // process.cwd() 在 standalone server 下是 apps/web
      // node:fs 的 require 形态（Next 对 app/ 下 node: 导入友好）
      const fs = require("node:fs") as typeof import("node:fs");
      cache = JSON.parse(
        fs.readFileSync("public/i18n/dict-chunks.json", "utf8"),
      ) as Record<string, string | string[]>;
    } catch {
      cache = null;
    }
  }
  const v = cache?.[locale];
  if (v == null) return null;
  const list = (Array.isArray(v) ? v : [v])
    .flatMap((s) => (typeof s === "string" ? s.split(/\s+/) : []))
    .filter((u) => /^\/_next\/static\/chunks\/[\w.-]+\.js$/.test(u));
  return list.length ? list : null;
}
