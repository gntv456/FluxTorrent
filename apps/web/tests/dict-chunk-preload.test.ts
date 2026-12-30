// 字典 chunk preload 清单（2026-11-11 提速批 #5）的回归。
//
// 背景：gen-dict-chunks.mjs 在 audit-labels 被拆成简繁共享块时，把第二个
// URL 用空格拼进同一个清单值；layout 把整串塞进**单个** <link rel="preload"
// href>——href 只能装一个 URL，浏览器当成一个地址请求，404。线上（简体中文
// 主字典 + audit 共享块）每个页面白挂一个 404 + 一条控制台报错，字典 preload
// 从未真正生效，从 2026-11-11 存活到 2026-12-18 的 UI 审计才抓到。本地构建
// 常常不拆 audit 块（清单是单 URL）所以此前从未复现。
//
// 这里守两层：读取侧把任何形状（数组 / 旧字符串 / 空格拼接的坏值）归一成
// 干净的 URL 数组；layout 侧逐个渲染 <link>，不许再把整串塞进单个 href。
import { readFileSync } from "node:fs";
import path from "node:path";
import fs from "node:fs";
import { afterEach, expect, it, vi } from "vitest";

const A = "/_next/static/chunks/1313.75a6166abd09a641.js";
const B = "/_next/static/chunks/6366-8f80efe1eaac6f68.js";

// 被测模块用 `require("node:fs")` 取 fs（Next 对 app/ 下 node: 导入的
// 推荐形态）——vitest 的 vi.mock 拦不住 require，只认 ESM import。改用
// spyOn：require 与 import 拿到同一个模块对象，spy 对两条路都生效。
let spy: ReturnType<typeof vi.spyOn> | undefined;

async function load(manifest: unknown, raw?: () => string) {
  vi.resetModules();
  spy?.mockRestore();
  const impl = ((p: fs.PathOrFileDescriptor) => {
    if (String(p) === "public/i18n/dict-chunks.json") {
      if (raw) return raw();
      return JSON.stringify(manifest);
    }
    return realRead(p);
  }) as typeof fs.readFileSync;
  spy = vi.spyOn(fs, "readFileSync").mockImplementation(impl);
  const mod = await import("@/lib/dict-chunks");
  return mod.readDictChunk;
}
const realRead = fs.readFileSync.bind(fs);

afterEach(() => {
  vi.unstubAllEnvs();
  spy?.mockRestore();
  spy = undefined;
  vi.resetModules();
});

it("开发服务不预取上次生产构建的旧脚本", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const read = await load({ "zh-CN": [A, B] });
  expect(read("zh-CN")).toBeNull();
});

it("数组清单：原样返回每个 chunk URL", async () => {
  const read = await load({ "zh-CN": [A, B], en: [A] });
  expect(read("zh-CN")).toEqual([A, B]);
  expect(read("en")).toEqual([A]);
});

it("旧字符串清单：归一成单元素数组", async () => {
  const read = await load({ "zh-CN": A });
  expect(read("zh-CN")).toEqual([A]);
});

it("空格拼接的坏值（线上一个多月的形状）：拆成两个 URL，不漏进 href", async () => {
  const read = await load({ "zh-CN": `${A} ${B}` });
  expect(read("zh-CN")).toEqual([A, B]);
});

it("形态不合法的条目被丢弃；语言缺失 / 清单不可读返回 null", async () => {
  const read = await load({
    "zh-CN": [A, "https://evil.example/x.js", "/etc/passwd", ""],
    ja: [],
  });
  expect(read("zh-CN")).toEqual([A]);
  expect(read("ja")).toBeNull();
  expect(read("fr")).toBeNull();

  const read2 = await load(null, () => {
    throw new Error("ENOENT");
  });
  expect(read2("zh-CN")).toBeNull();
});

it("layout 逐个渲染 preload link，不再把清单值塞进单个 href", () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, "..", "app", "layout.tsx"),
    "utf8",
  );
  expect(src).toMatch(/dictChunkHrefs\?\.map\(/);
  expect(src).toMatch(
    /<link key=\{href\} rel="preload" href=\{href\} as="script"/,
  );
  // 旧写法：单个 link 直接吃 readDictChunk 的返回值
  expect(src).not.toMatch(/href=\{dictChunkHref\}/);
});

it("生成脚本把清单写成数组（每个 URL 一个元素）", () => {
  const src = fs.readFileSync(
    path.resolve(__dirname, "..", "..", "..", "scripts", "gen-dict-chunks.mjs"),
    "utf8",
  );
  expect(src).toMatch(/v\.split\(" "\)\.filter\(Boolean\)/);
});
