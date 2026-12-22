/** 2026-12-22 IA 第三轮回归：路由入链普查、孤儿子页入口、资源发现组页头统一。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("孤儿子页入口（2026-12-22 路由普查）", () => {
  it("/games/bigsmall/road：真正渲染的 _room.tsx 里有入口（不在死文件 _inner）", () => {
    const room = read("app/(main)/games/bigsmall/_room.tsx");
    expect(room).toContain('href="/games/bigsmall/road"');
    expect(room).toContain("<GameSubpageLink");
  });

  it("/games/pet/log：父页侧栏有入口", () => {
    const pet = read("app/(main)/games/pet/_inner.tsx");
    expect(pet).toContain('href="/games/pet/log"');
  });

  it("两条子页都保留「← 返回父页」的出口", () => {
    expect(read("components/game/bigsmall-road.tsx")).toContain(
      'href="/games/bigsmall"',
    );
    expect(read("components/game/pet-log.tsx")).toContain(
      'href="/games/pet"',
    );
  });

  it("GameSubpageLink 由 game-kit 导出；零使用的 subpage-link.tsx 已删", () => {
    const kit = read("components/game/game-kit.tsx");
    expect(kit).toMatch(/export function GameSubpageLink\(/);
    expect(() => read("components/game/subpage-link.tsx")).toThrow();
  });
});

describe("资源发现组页头统一（2026-12-22）", () => {
  const pages: [string, string][] = [
    ["app/(main)/collections/page.tsx", "dict.collections.title"],
    ["app/(main)/artists/page.tsx", "dict.artists.title"],
    ["app/(main)/networks/page.tsx", "dict.networks.title"],
    ["app/(main)/subtitle-groups/page.tsx", "dict.subtitleGroups.title"],
    ["app/(main)/endangered/page.tsx", "dict.endangered.title"],
  ];
  for (const [file, titleExpr] of pages) {
    it(`${file} 走 PageHeader，眉标 = 首页 / 本页标题`, () => {
      const s = read(file);
      expect(s).toContain("<PageHeader");
      expect(s).toContain("eyebrow={`${dict.my.homeCrumb} / ${");
      expect(s).not.toMatch(/<h1[\s>]/);
      expect(titleExpr).toBeTruthy();
    });
  }

  it("/avatar-frames 走 PageHeader，眉标与 /dressup 同为「我的 / …」", () => {
    const s = read("app/(main)/avatar-frames/_inner.tsx");
    expect(s).toContain("<PageHeader");
    expect(s).toContain("eyebrow={`${dict.my.title} / ${dict.frames.title}`}");
    expect(s).not.toMatch(/<h1[\s>]/);
    expect(s).toContain('href="/dressup"');
  });
});

describe("路由入链普查守卫：已知孤儿清单不回升", () => {
  // 这两条此前全站零入口（只有子页自己的「← 返回」），本轮补齐后不许再退回。
  it("/games/bigsmall/road 与 /games/pet/log 在父页之外至少各有一处入口", () => {
    const parents =
      read("app/(main)/games/bigsmall/_room.tsx") +
      read("app/(main)/games/pet/_inner.tsx");
    expect(parents).toMatch(/href="\/games\/bigsmall\/road"/);
    expect(parents).toMatch(/href="\/games\/pet\/log"/);
  });
});

describe("匿名自救页白名单（middleware PUBLIC_PATHS，2026-12-22 第四轮）", () => {
  // 这些页的目标用户本来就没有有效 token（未激活 / 被封 / 申诉中），
  // 准入闸门若把它们弹去 /login，邮件与页脚里给的自救链接就永远走不到。
  // /email-verify 当年就是这个坑（P-108）；本轮发现 /self-unban 同样漏在表外。
  it("/self-unban 与 /email-verify、/appeals、/ban-log 同在 PUBLIC_PATHS", () => {
    const mw = read("middleware.ts");
    const block = mw.slice(
      0,
      mw.indexOf("]", mw.indexOf("const PUBLIC_PATHS")),
    );
    const must = [
      "/self-unban",
      "/email-verify",
      "/appeals",
      "/ban-log",
      "/apply",
    ];
    for (const p of must) {
      expect(block, `PUBLIC_PATHS 应含 ${p}`).toContain(`"${p}"`);
    }
  });
});
