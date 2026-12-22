/** IA 收口（2026-12-21）的导航回归：签到升一级、「更多」按任务拆两组。
 *  独立于 nav-menu.test.ts（该文件贴 300 行门禁顶），只放本次新增的行为断言。 */
import { describe, expect, it } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { defaultNav } from "@/lib/nav-menu";
import { buildPaletteSections, makeNavKeywords } from "@/lib/nav-keywords";

const build = (
  modules: (k: string) => boolean,
  dims?: (k: string) => boolean,
) =>
  defaultNav({
    nav: zhCN.nav,
    tabbar: zhCN.tabbar,
    currency: "魔力",
    modules,
    dims,
    customItems: [],
  });
const hrefsOf = (items: { href: string }[]) => items.map((i) => i.href);

describe("IA 收口：签到升一级", () => {
  it("签到在一级，位于保种区与发布之间", () => {
    const r = build(() => true);
    expect(hrefsOf(r.primary)).toEqual([
      "/", "/forums", "/torrents", "/preserve", "/checkin", "/upload",
    ]);
  });
  it("attendance 模块关 → 签到一级项消失，且不出现在任何组里", () => {
    const r = build((k) => k !== "attendance");
    expect(r.primary.some((p) => p.href === "/checkin")).toBe(false);
    expect(
      r.groups.flatMap((g) => g.items).some((i) => i.href === "/checkin"),
    ).toBe(false);
  });
});

describe("IA 收口：「更多」7 组，按任务分组（2026-12-22 补至 38 条）", () => {
  const r = build(() => true);

  it("7 组 38 条（资源发现 +合集与系列、帮助与支持 +帮助中心）", () => {
    expect(r.groups).toHaveLength(7);
    expect(r.groups.reduce((n, g) => n + g.items.length, 0)).toBe(38);
  });

  it("课本自「字幕与保种」迁入「资源发现」", () => {
    expect(hrefsOf(r.groups[0].items)).toContain("/textbooks");
    expect(hrefsOf(r.groups[1].items)).not.toContain("/textbooks");
  });

  it("我的魔力组：/my-spark 条目名与组名分开（不再是同一个字）", () => {
    const g = r.groups.find((x) => x.group === "我的魔力")!;
    expect(g.group).toBe("我的魔力");
    const it = g.items.find((i) => i.href === "/my-spark")!;
    expect(it.label).toBe("魔力总览");
    expect(it.label).not.toBe(g.group);
    // 组名与条目名在抽屉里是两行——条目数 6 且末项是明细
    expect(hrefsOf(g.items)).toEqual([
      "/shop", "/bank", "/magic-pool", "/tasks", "/my-spark", "/me/sparks",
    ]);
  });

  it("我的事务组：消息 · H&R · 契约 · 追更 · 邀请 · 绩效", () => {
    const g = r.groups.find((x) => x.group === "我的事务")!;
    expect(hrefsOf(g.items)).toEqual([
      "/messages", "/myhr", "/contracts", "/me/subscriptions",
      "/invites", "/jixiao",
    ]);
  });

  it("帮助与支持组：帮助中心 · FAQ · 客户端指南 · Wiki · 捐赠", () => {
    const g = r.groups.find((x) => x.group === "帮助与支持")!;
    expect(hrefsOf(g.items)).toEqual(
      ["/help", "/faq", "/clients", "/wiki", "/donate"],
    );
  });

  it("成长组不再含绩效/邀请", () => {
    const g = r.groups.find((x) => x.group === "我的成长")!;
    expect(hrefsOf(g.items)).not.toContain("/jixiao");
    expect(hrefsOf(g.items)).not.toContain("/invites");
  });

  it("全模块关闭：恒可见条目仍撑住两个新组", () => {
    const off = build(() => false);
    const mine = off.groups.find((g) => g.group === "我的事务")!;
    expect(hrefsOf(mine.items)).toEqual(
      ["/myhr", "/contracts", "/me/subscriptions"],
    );
    const help = off.groups.find((g) => g.group === "帮助与支持")!;
    expect(hrefsOf(help.items)).toEqual(["/help", "/faq", "/clients"]);
  });
});

describe("IA 收口：⌘K 别名与一级子菜单可达", () => {
  const kw = makeNavKeywords(zhCN.nav.alias);

  it("死前缀已修：/magic-pool 能命中别名", () => {
    expect(kw("/magic-pool")).toContain("站免池");
  });

  it("新增 10 条别名都能按中文搜到", () => {
    const cases: [string, string][] = [
      ["/my-spark", "火花"],
      ["/me/sparks", "明细"],
      ["/me/subscriptions", "追更"],
      ["/me/achievements", "成就"],
      ["/medal-wall", "勋章墙"],
      ["/resurrections", "拯救"],
      ["/endangered", "濒危"],
      ["/teams", "保种协作"],
      ["/classes", "等级"],
      ["/jixiao", "绩效"],
    ];
    for (const [href, word] of cases) {
      expect(kw(href), `${href} 缺别名 ${word}`).toContain(word);
    }
  });

  it("/my-spark 不被 /my 前缀抢走，/my 本身仍命中", () => {
    expect(kw("/my-spark")).toContain("火花");
    expect(kw("/my")).toContain("个人中心");
  });

  it("命令面板首段含保种区▾的「拯救区」，且保种区自身不重复", () => {
    const { primary } = build(() => true);
    const s = buildPaletteSections(primary, [], "导航", kw);
    const main = s[0].items.map((i) => i.href);
    expect(main).toContain("/resurrections");
    expect(main.filter((h) => h === "/preserve")).toHaveLength(1);
  });
});
