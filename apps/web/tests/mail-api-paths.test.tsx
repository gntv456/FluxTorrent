import { beforeAll, describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** 2026-12-23 浏览器走查抓到的系统性 bug：api-client 不给路径加前缀，
 *  调用方必须自带 /api/v1/。信箱 24 处调用全部漏了前缀——单测测纯函数
 *  抓不到（数据层是空的），页面所有视图都是空壳。这条守卫扫源码：
 *  任何指向 API 域（messages / me / staffmessages / stafftickets /
 *  contactstaff）的路径字面量都必须带 /api/v1/。不猜调用形式（换行 /
 *  先赋常量再调用的写法都要抓到）。 */
describe("接口路径前缀守卫（components/mail）", () => {
  const dir = resolve(__dirname, "../components/mail");
  const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f));
  const API_DOMAIN = new RegExp(
    "([\"'`])(/(?:api/v1/)?(?:messages|me|staffmessages|stafftickets" +
      "|contactstaff|reports)\\b[^\"'`]*)(?:\\1|`)",
    "g",
  );
  const hits: { file: string; path: string }[] = [];
  beforeAll(() => {
    for (const f of files) {
      const src = readFileSync(join(dir, f), "utf8");
      // 跳过注释行（types.ts 的历史说明里有 redirect("/contactstaff") 字样）
      const code = src
        .split("\n")
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
        .join("\n");
      for (const m of code.matchAll(API_DOMAIN)) {
        hits.push({ file: f, path: m[2] });
      }
    }
  });
  it("每个 API 路径字面量都以 /api/v1/ 开头", () => {
    const bad = hits.filter((h) => !h.path.startsWith("/api/v1/"));
    expect(bad.map((b) => `${b.file}: ${b.path}`)).toEqual([]);
  });
  // 自检：守卫本身要看到全部 30 条（手数过的），少一条就是正则失效的假绿
  // （2026-12-23 选择模式给 mail-actions 加了 staffmessages/{action} 与
  //  alerts/archive 两条，24 → 26；IA v2.5 私信会话：+threads×2 +with
  //  +markread all 分支 −sent，26 → 29；IA v2.6 举报提交 /reports 29 → 30）
  it("守卫自检：抓到全部 30 条路径，分布在 6 个文件", () => {
    expect(hits.length).toBe(30);
    expect(new Set(hits.map((h) => h.file)).size).toBe(6);
  });
  it("源码里没有残缺的 /api/v1// 或 post\" 垃圾（sed 事故的残迹）", () => {
    for (const f of files) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/\/api\/v1\/\//);
      expect(src).not.toMatch(/\((post|get)"/);
    }
  });
});
