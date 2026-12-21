import { describe, expect, it } from "vitest";
import {
  buildNav,
  customNav,
  defaultNav,
  type MenuItem,
} from "@/lib/nav-menu";

/** 导航配置单源（M2）快照测试：桌面/抽屉/底 Tab 三处共用这份构建。
 *  变更分组结构/条目顺序是有意为之的设计决策——改这里须同步概念稿 §2。 */

const nav = {
  home: "首页",
  library: "资源库",
  official: "官种",
  forums: "论坛",
  messages: "消息",
  textbooks: "课本",
  medals: "我的勋章",
  top: "排行",
  magicPool: "站免池",
  myhr: "我的H&R",
  sparkLedger: "魔力明细",
  classes: "等级要求",
  contests: "大赛",
  medalWall: "勋章墙",
  frames: "头像挂件",
  gomoku: "五子棋",
  faq: "FAQ",
  donate: "捐赠",
  games: "娱乐屋",
  farm: "农场",
  dressup: "装扮",
  tasks: "任务",
  bank: "魔力银行",
  invites: "邀请",
  subtitles: "字幕",
  friends: "社交",
  requests: "求种",
  offers: "候选",
  jixiao: "绩效",
  preserve: "保种区",
  endangered: "濒危预警",
  teams: "保种协作",
  networks: "出品方",
  artists: "艺人",
  seasonal: "当季新番",
  subtitleGroups: "字幕组",
  subsCenter: "追更中心",
  upload: "发布",
  exams: "我的考核",
  achievements: "成就墙",
  resurrections: "复活任务",
  discoverRes: "资源发现",
  discoverSubs: "字幕与保种",
  spark: "{magic}经济",
  // IA 收口（2026-12-21）：组名 / 条目名 / 两组新名（与 zh-CN 字典同值）
  sparkGroup: "我的{magic}",
  mySpark: "{magic}总览",
  growth: "我的成长",
  myStuff: "我的事务",
  help: "帮助与支持",
  fun: "娱乐",
  more: "更多",
};
const tabbar = { shop: "商店" };
const allOn = () => true;

describe("defaultNav", () => {
  it("全模块开启时一级 6 项 + 7 分组，顺序稳定（快照）", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      customItems: [],
    });
    // 2026-11-16 站长定稿：默认一级 = 首页/论坛/资源库/保种区/发布
    // （教育四级导航只在教育板块站点挂，本快照无教育分类不出现）
    // 2026-12-21 IA 收口：签到升一级（唯一日活动作，此前埋在「更多」三级）
    expect(r.primary.map((p) => p.href)).toEqual([
      "/",
      "/forums",
      "/torrents",
      "/preserve",
      "/checkin",
      "/upload",
    ]);
    // IA 收口：原「更多」按任务拆成「我的事务」+「帮助与支持」（6→7 组）
    expect(r.groups.map((g) => g.group)).toEqual([
      "资源发现",
      "字幕与保种",
      "我的魔力",
      "我的成长",
      "娱乐",
      "我的事务",
      "帮助与支持",
    ]);
    // {magic} 占位替换：组名与条目名都生效
    expect(r.groups[2].group).toBe("我的魔力");
    // 魔力组末两项：魔力总览 / 魔力明细（0226 C5 新增）——条目名与组名分开
    expect(r.groups[2].items.at(-2)?.label).toBe("魔力总览");
    expect(r.groups[2].items.at(-1)?.label).toBe("魔力明细");
    // 成长组首项：等级要求公开页（0226 P2 触点 #2）
    expect(r.groups[3].items[0]?.href).toBe("/classes");
    // 保种区升一级后，「字幕与保种」组里不再重复
    const subs = r.groups[1];
    expect(subs.items.some((i) => i.href === "/preserve")).toBe(false);
    // 2026-11-27 站长定稿：保种区一级挂下拉两子菜单——保种区/拯救区；
    // 复活任务随迁拯救区，「成长」组不再重复
    const preserveItem = r.primary.find((p) => p.href === "/preserve");
    expect(preserveItem?.sub?.map((s) => s.href)).toEqual([
      "/preserve",
      "/resurrections",
    ]);
    expect(r.groups[3].items.some((i) => i.href === "/resurrections")).toBe(
      false,
    );
  });

  it("拯救区子菜单跟随 resurrections 模块开关：关 → 保种区下拉只剩自身", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: (k) => k !== "resurrections",
      customItems: [],
    });
    const preserveItem = r.primary.find((p) => p.href === "/preserve");
    expect(preserveItem?.sub?.map((s) => s.href)).toEqual(["/preserve"]);
  });

  it("模块开关过滤：forums 关闭一级消失，games 关闭娱乐组剔除", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: (k) => !(k === "forums" || k === "games"),
      customItems: [],
    });
    expect(r.primary.some((p) => p.href === "/forums")).toBe(false);
    const fun = r.groups.find((g) => g.group === "娱乐")!;
    expect(fun.items.some((i) => i.href === "/games")).toBe(false);
  });

  it("维度开关：network 维度在 → 出品方入口出现；缺 dims → 不出现", () => {
    const on = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      dims: (k) => k === "network",
      customItems: [],
    });
    expect(
      on.groups
        .flatMap((g) => g.items)
        .some((i) => i.href === "/networks"),
    ).toBe(true);
    // 未传 dims：缺省全闭，不给空页面入口
    const off = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      customItems: [],
    });
    expect(
      off.groups
        .flatMap((g) => g.items)
        .some((i) => i.href === "/networks"),
    ).toBe(false);
  });

  it("维度开关：artist 维度在 → 艺人入口出现（与 network 并列）", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      dims: (k) => k === "artist",
      customItems: [],
    });
    const hrefs = r.groups.flatMap((g) => g.items).map((i) => i.href);
    expect(hrefs).toContain("/artists");
    // artist 挂载不影响 network：未开 network 时出品方入口仍不出现
    expect(hrefs).not.toContain("/networks");
  });

  it("追更中心恒在「我的事务」组（无订阅时空态，非模块门控）", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: () => false,
      customItems: [],
    });
    // IA 收口（2026-12-21）：原「更多」组拆分，追更归「我的事务」（详见 nav-ia-regroup.test.ts）
    const mine = r.groups.find((g) => g.group === "我的事务")!;
    expect(mine.items.some((i) => i.href === "/me/subscriptions")).toBe(true);
  });

  it("维度开关：air_season/subtitle_group → 动漫站两个入口出现", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      dims: (k) => k === "air_season" || k === "subtitle_group",
      customItems: [],
    });
    const hrefs = r.groups.flatMap((g) => g.items).map((i) => i.href);
    expect(hrefs).toContain("/seasonal");
    expect(hrefs).toContain("/subtitle-groups");
    // 未挂 network/artist：对应入口仍不出现
    expect(hrefs).not.toContain("/networks");
    expect(hrefs).not.toContain("/artists");
  });

  it("站型闸门：ebook 站即便残留 id=13 分类也不挂教育资源（百灵口径）", () => {
    const cats = [
      { id: 13, name: "教育资源", icon_key: "edu" },
      { id: 1, name: "文学", icon_key: "book" },
    ];
    const base = {
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      customItems: [],
      libraryCats: cats,
    };
    // 综合站/未传站型：照旧挂出四级导航（不误伤历史调用方）
    for (const siteType of [undefined, "general", "education"]) {
      const on = defaultNav({ ...base, siteType });
      expect(on.primary.some((p) => p.edu === true)).toBe(true);
    }
    // ebook 站：id=13 仍在（0455 残留 / merge 保留），但入口下线
    const off = defaultNav({ ...base, siteType: "ebook" });
    expect(off.primary.some((p) => p.edu === true)).toBe(false);
    expect(off.primary.some((p) => p.href === "/torrents?category_id=13")).toBe(
      false,
    );
    // 资源库本身不受影响
    expect(off.primary.some((p) => p.href === "/torrents")).toBe(true);
  });

  it("id=13 碰撞：非 edu 图标的分类不误挂教育资源（百灵实证）", () => {
    const r = defaultNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      customItems: [],
      siteType: "general",
      libraryCats: [{ id: 13, name: "综艺娱乐", icon_key: "variety" }],
    });
    expect(r.primary.some((p) => p.edu === true)).toBe(false);
  });
});

describe("customNav", () => {
  const items = [
    { id: 1, parent_id: 0, label: "自A", url: "/a", location: "topbar" },
    { id: 2, parent_id: 1, label: "子1", url: "/a/1", location: "topbar" },
  ] as unknown as MenuItem[];

  it("自定义生效：一级取 top 项、子项成组", () => {
    const r = customNav(items);
    expect(r.active).toBe(true);
    expect(r.primary).toEqual([{ href: "/a", label: "自A" }]);
    expect(r.groups).toEqual([
      { group: "自A", items: [{ href: "/a/1", label: "子1" }] },
    ]);
  });

  it("buildNav：自定义优先、空则回退默认", () => {
    const custom = buildNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      customItems: items,
    });
    expect(custom.primary[0].label).toBe("自A");
    const fallback = buildNav({
      nav,
      tabbar,
      currency: "魔力",
      modules: allOn,
      customItems: [],
    });
    expect(fallback.primary[0].label).toBe("首页");
  });
});
