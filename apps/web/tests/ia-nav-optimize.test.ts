/** 2026-12-22 IA 优化回归：帮助中心/合集入导航、⌘K 常用页面分组与别名修复。 */
import { describe, expect, it } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { defaultNav } from "@/lib/nav-menu";
import { buildPaletteSections, makeNavKeywords } from "@/lib/nav-keywords";
import { utilityNavItems } from "@/lib/nav-utility";
import { reportComposeHref } from "@/lib/mail-redirect";
import {
  flattenSections,
  matchesQuery,
} from "@/components/command-palette-core";

const built = defaultNav({
  nav: zhCN.nav,
  tabbar: zhCN.tabbar,
  currency: "魔力",
  modules: () => true,
  customItems: [],
});
const kw = makeNavKeywords(zhCN.nav.alias);
const sections = buildPaletteSections(
  built.primary,
  built.groups,
  zhCN.common.cpSectionMain,
  kw,
  { group: zhCN.common.cpSectionUtil, items: utilityNavItems(zhCN) },
);
const rows = flattenSections(sections);
const hits = (q: string) =>
  rows.filter((r) => matchesQuery(r, q)).map((r) => r.href);

describe("导航入口补齐（2026-12-22）", () => {
  it("合集与系列进入「资源发现」组", () => {
    const discover = built.groups.find((g) => g.group === "资源发现")!;
    expect(discover.items.map((i) => i.href)).toContain("/collections");
  });

  it("帮助中心进入「帮助与支持」组首位", () => {
    const help = built.groups.find((g) => g.group === "帮助与支持")!;
    expect(help.items[0]).toEqual({ href: "/help", label: "帮助中心" });
  });

  it("7 组 38 条（6 + 38 个入口）", () => {
    expect(built.groups).toHaveLength(7);
    expect(built.groups.reduce((n, g) => n + g.items.length, 0)).toBe(38);
  });
});

describe("⌘K 常用页面分组（2026-12-22）", () => {
  it("分组追加在导航各段之后，且与导航树同 href 不重复", () => {
    const last = sections[sections.length - 1];
    expect(last.group).toBe("常用页面");
    const allHrefs = rows.map((r) => r.href);
    expect(new Set(allHrefs).size).toBe(allHrefs.length);
    expect(last.items.some((i) => i.href === "/help")).toBe(false);
    expect(last.items.some((i) => i.href === "/collections")).toBe(false);
    // 信箱重设计（2026-12-23）：通知中心并入信箱，入口带视图参数
    expect(last.items.some((i) => i.href === "/mail?v=notices")).toBe(true);
    // 旧四路由已收编，不能再作为导航目标出现
    const legacy = [
      "/messages", "/notifications", "/staffbox", "/contactstaff",
    ];
    for (const old of legacy) {
      expect(last.items.some((i) => i.href === old)).toBe(false);
    }
  });

  it("实用页按中文/英文别名可搜到", () => {
    const cases: [string, string][] = [
      ["帮助中心", "/help"],
      ["合集", "/collections"],
      ["会员", "/users"],
      ["信箱", "/mail?v=notices"],
      ["个人中心", "/my"],
      ["设置", "/my"],
      ["规则", "/rules"],
      ["关于", "/about"],
      ["举报", reportComposeHref(null, null)],
      ["我的工单", "/mail?v=tickets"],
      ["订阅", "/getrss"],
      ["收藏", "/me/subscriptions"],
      ["作品", "/collections"],
      ["api", "/api-docs"],
      ["装扮", "/dressup"],
      ["头像挂件", "/avatar-frames"],
    ];
    for (const [q, href] of cases) {
      expect(hits(q), `⌘K「${q}」应能命中 ${href}`).toContain(href);
    }
  });
});

describe("⌘K 别名表修复（2026-12-22）", () => {
  it("旧死别名（/frames、/user、/settings）不再命中任何别名", () => {
    expect(kw("/frames")).toBe("");
    expect(kw("/user")).toBe("");
    expect(kw("/settings")).toBe("");
  });

  it("改为真实路径后命中：/avatar-frames、/users、/my 设置词", () => {
    expect(kw("/avatar-frames")).toContain("头像挂件");
    expect(kw("/users")).toContain("会员");
    expect(kw("/my")).toContain("设置");
  });
});
