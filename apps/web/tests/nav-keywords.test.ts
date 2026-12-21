import { describe, expect, it } from "vitest";
import {
  buildPaletteSections,
  makeNavKeywords,
  parseAlias,
} from "@/lib/nav-keywords";
import type { NavGroup, NavItem } from "@/lib/nav-menu";

// 别名表格式与词典 i18n/*.ts 的 nav.alias 一致：路径=别名串，分号分隔
const SPEC = [
  "/=home index 首页 主页",
  "/torrents=seed torrent 资源库",
  "/top=rank top 排行 榜单",
  "/forum=forum 论坛",
].join(";");

const navKeywords = makeNavKeywords(SPEC);

describe("parseAlias（别名表解析）", () => {
  it("按分号拆条目、按等号拆路径与别名", () => {
    expect(parseAlias(SPEC)).toEqual([
      ["/", "home index 首页 主页"],
      ["/torrents", "seed torrent 资源库"],
      ["/top", "rank top 排行 榜单"],
      ["/forum", "forum 论坛"],
    ]);
  });
  it("容忍空段、缺等号、空别名——坏条目丢弃，好条目保留并 trim", () => {
    // =y（空路径）、/b=（空别名）、纯空格段 → 丢弃；/a 与 /c → 保留
    expect(parseAlias(";;/a=x;;=y;/b=;;  ;/c= z ;")).toEqual([
      ["/a", "x"],
      ["/c", "z"],
    ]);
  });
});

describe("navKeywords（命令面板关键词表）", () => {
  it("精确路径与子路径都命中同一别名集", () => {
    expect(navKeywords("/top")).toContain("排行");
    expect(navKeywords("/top")).toContain("rank");
  });
  it("英文别名可用", () => {
    expect(navKeywords("/torrents")).toContain("torrent");
  });
  it("长前缀优先，/top 不会被 / 抢走", () => {
    expect(navKeywords("/")).toContain("首页");
    expect(navKeywords("/top")).not.toContain("首页");
  });
  it("子路径与查询串继承父前缀别名", () => {
    expect(navKeywords("/torrents/123")).toContain("资源库");
    expect(navKeywords("/torrents?cat=1")).toContain("资源库");
  });
  it("前缀只按路径段匹配，/to 不算 /top 的子路径", () => {
    expect(navKeywords("/tops")).toBe("");
  });
  it("未知路径返回空串；空表恒返回空串", () => {
    expect(navKeywords("/no-such-page")).toBe("");
    expect(makeNavKeywords("")("/top")).toBe("");
  });
});

const tree: NavItem[] = [
  { href: "/", label: "首页" },
  {
    href: "/torrents",
    label: "资源库",
    sub: [
      { label: "全部", href: "/torrents", items: [] },
      { label: "电影", href: "/torrents?cat=1", items: [] },
    ],
  },
];
const groups: NavGroup[] = [{ group: "福利", items: tree }];

describe("buildPaletteSections（导航树 → 面板分组）", () => {
  const sections = buildPaletteSections(tree, groups, "导航", navKeywords);

  it("一级项进首组；sub.href 等于一级 href 时不重复加入", () => {
    expect(sections[0].group).toBe("导航");
    // 「全部」的 href 与「资源库」相同 → 首段只有一级项本身 + 「电影」
    expect(sections[0].items.map((i) => i.href)).toEqual(
      ["/", "/torrents", "/torrents?cat=1"],
    );
    // 展开出的子项带父级 hint
    expect(sections[0].items[2]?.hint).toBe("资源库");
  });
  it("一级 sub 在首段可达（保种区▾的拯救区），同 href 同 section 只保留一次", () => {
    // IA 收口（2026-12-21）：此前首段只收一级项本身，拯救区在 ⌘K 不可达
    const p: NavItem[] = [{
      href: "/preserve", label: "保种区",
      sub: [
        { label: "保种区", href: "/preserve", items: [] },
        { label: "拯救区", href: "/resurrections", items: [] },
        { label: "拯救区(重)", href: "/resurrections", items: [] },
      ],
    }];
    const s = buildPaletteSections(p, [], "导航", navKeywords);
    expect(s[0].items.map((i) => i.href)).toEqual(
      ["/preserve", "/resurrections"],
    );
  });
  it("二级 sub 展开，hint 为父级名，并带别名", () => {
    const sub = sections[1].items.filter((i) => i.hint === "资源库");
    expect(sub.map((i) => i.href)).toEqual(["/torrents", "/torrents?cat=1"]);
    expect(sub[1].keywords).toContain("torrent");
  });
  it("无别名表的路径 keywords 为空串而非 undefined", () => {
    const none = buildPaletteSections(tree, [], "导航", makeNavKeywords(""));
    expect(none[0].items[0].keywords).toBe("");
  });
});
