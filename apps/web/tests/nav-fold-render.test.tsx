import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { zhCN } from "@/i18n/zh-CN";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

/** 顶栏收纳（2026-12-13）：放不下时末尾的一级项收进「更多」。
 *
 *  jsdom 里没有布局，量尺量不出宽度，useNavFold 永远算出 0——所以收纳后的
 *  DOM 只能把它 mock 成固定值来验。真实宽度下的行为由浏览器实测覆盖。 */

const h = vi.hoisted(() => ({ fold: 0 }));

vi.mock("@/lib/hooks/use-nav-fold", async (importOriginal) => {
  type Mod = typeof import("@/lib/hooks/use-nav-fold");
  const orig = await importOriginal<Mod>();
  return {
    ...orig,
    useNavFold: () => ({
      fold: h.fold,
      measureRef: () => {},
      menuRef: () => {},
    }),
  };
});

import { MainMenu } from "@/components/main-menu";
import { defaultNav } from "@/lib/nav-menu";
import { buildNavTree, leavesOf } from "@/lib/nav-tree";

const built = defaultNav({
  nav: zhCN.nav,
  tabbar: zhCN.tabbar,
  currency: "魔力",
  modules: () => true,
  customItems: [],
  libraryCats: [{ id: 1, name: "电影" }],
});
const moreLabel = `${zhCN.nav.more} ▾`;
/** 全量叶子，作为「入口一个都不能少」的基准 */
const fullTreeLeaves = leavesOf(
  buildNavTree(built.primary, built.groups, moreLabel),
).filter((n) => n.children.length === 0);

function mount() {
  return render(
    <MainMenu
      items={built.primary}
      groups={built.groups}
      moreLabel={moreLabel}
      ariaLabel={zhCN.nav.ariaPrimary}
    />,
  );
}
const hrefsOf = (root: ParentNode) =>
  new Set(
    Array.from(root.querySelectorAll("a"))
      .map((a) => a.getAttribute("href"))
      .filter((x): x is string => !!x),
  );

afterEach(() => {
  cleanup();
  h.fold = 0;
});

describe("顶栏收纳：末尾一级项进「更多」", () => {
  it("fold=0：一级项全铺出来，与改动前一致", () => {
    h.fold = 0;
    const { container } = mount();
    const top = Array.from(container.querySelectorAll(".mainmenu > li"));
    const labels = top.map((li) =>
      (li.querySelector(".mainmenu-link")?.textContent ?? "")
        .replace("▾", "")
        .trim(),
    );
    // IA 收口（2026-12-21）：签到升一级，排在保种区与发布之间
    expect(labels).toEqual([
      zhCN.nav.home,
      zhCN.nav.forums,
      zhCN.nav.library,
      zhCN.nav.preserve,
      zhCN.nav.checkin,
      zhCN.nav.upload,
      zhCN.nav.more,
    ]);
  });

  it("fold=2：顶栏少两项，被收的两项在「更多」里且顺序不变", () => {
    h.fold = 2;
    const { container } = mount();
    const top = Array.from(container.querySelectorAll(".mainmenu > li"));
    const labels = top.map((li) =>
      (li.querySelector(".mainmenu-link")?.textContent ?? "")
        .replace("▾", "")
        .trim(),
    );
    expect(labels).toEqual([
      zhCN.nav.home,
      zhCN.nav.forums,
      zhCN.nav.library,
      zhCN.nav.preserve,
      zhCN.nav.more,
    ]);
    // 「更多」的面板里，最前面两行就是被收起的「签到」「发布」
    const morePanel = container.querySelector<HTMLElement>(
      ".mainmenu > li:last-child > .nd-list",
    )!;
    const rows = Array.from(
      within(morePanel)
        .getAllByRole("listitem")
        .filter((li) => li.parentElement === morePanel),
    );
    const rowLabels = rows.map((li) =>
      (li.querySelector(".nd-label")?.textContent ?? "").trim(),
    );
    expect(rowLabels.slice(0, 2)).toEqual([zhCN.nav.checkin, zhCN.nav.upload]);
    // 原有分组跟在后面
    expect(rowLabels.slice(2)).toEqual(built.groups.map((g) => g.group));
  });

  it("收纳后每个叶子入口仍在 DOM 里（一个都不少）", () => {
    // IA 收口后一级 6 项：折叠上限 6（全收进「更多」只剩「更多」自身）
    for (const f of [0, 1, 2, 3, 4, 5, 6]) {
      h.fold = f;
      const { container } = mount();
      const got = hrefsOf(container);
      for (const leaf of fullTreeLeaves) {
        expect(got.has(leaf.href), `fold=${f} 缺入口 ${leaf.label}`).toBe(true);
      }
      cleanup();
    }
  });

  it("被收起的「保种区」在「更多」里仍可再展开（它的两个子项在）", () => {
    // IA 收口后保种区排第 4（后面还有签到/发布），fold=3 才轮到它被收
    h.fold = 3;
    const { container } = mount();
    const morePanel = container.querySelector<HTMLElement>(
      ".mainmenu > li:last-child > .nd-list",
    )!;
    // 直接子行里找（不靠文本：一级「保种区」与它的子项「保种区」同名）
    const rows = Array.from(morePanel.children).filter(
      (e) => e.tagName === "LI",
    );
    const rowLabel = (e: Element) =>
      e.querySelector(":scope > .nd-row .nd-label")?.textContent?.trim();
    const li = rows.find((e) => rowLabel(e) === zhCN.nav.preserve)!;
    expect(li).toBeTruthy();
    // 带子级 ⇒ 是 button（aria-expanded），且子面板存在
    const btn = li.querySelector(":scope > .nd-row");
    expect(btn?.tagName).toBe("BUTTON");
    expect(btn?.getAttribute("aria-haspopup")).toBe("true");
    expect(btn?.getAttribute("aria-expanded")).toMatch(/true|false/);
    const sub = li.querySelector(":scope > .nd-list");
    expect(sub).not.toBeNull();
    const subLabels = Array.from(sub!.querySelectorAll(".nd-label")).map(
      (e) => e.textContent?.trim(),
    );
    expect(subLabels).toContain(zhCN.nav.preserveZone);
    expect(subLabels).toContain(zhCN.nav.rescueZone);
  });

  it("被收起的「发布」在「更多」里是直达链接", () => {
    h.fold = 2;
    const { container } = mount();
    const morePanel = container.querySelector<HTMLElement>(
      ".mainmenu > li:last-child > .nd-list",
    )!;
    const row = within(morePanel)
      .getByText(zhCN.nav.upload)
      .closest("li")!;
    const link = row.querySelector(":scope > .nd-row");
    expect(link?.tagName).toBe("A");
    expect(link?.getAttribute("href")).toBe("/upload");
  });

  it("量尺存在、对读屏隐藏、里面没有链接", () => {
    h.fold = 2;
    const { container } = mount();
    const ruler = container.querySelector(".mainmenu-measure")!;
    expect(ruler).not.toBeNull();
    expect(ruler.getAttribute("aria-hidden")).toBe("true");
    expect(ruler.querySelectorAll("a, button").length).toBe(0);
    // 量尺是全量（不收纳）；IA 收口（2026-12-21）签到升一级：5 项 + 「更多」= 7
    expect(ruler.querySelectorAll("li").length).toBe(7);
  });

  it("「更多」仍是最后一个一级项（右对齐反手依赖这一点）", () => {
    for (const f of [0, 1, 2]) {
      h.fold = f;
      const { container } = mount();
      const top = Array.from(container.querySelectorAll(".mainmenu > li"));
      const last = top[top.length - 1];
      expect(
        (last.querySelector(".mainmenu-link")?.textContent ?? "")
          .replace("▾", "")
          .trim(),
      ).toBe(zhCN.nav.more);
      cleanup();
    }
  });

  it("收纳后「更多」面板仍是右缘反手（nd-list--flip），其它一级不带", () => {
    // flip 由「是不是铺出来的最后一项」决定，必须跟 shown 走而不是 tree：
    // 用 tree 的话收纳 2 项时条件永假，「更多」面板在 1024 宽会出屏。
    for (const f of [0, 1, 2, 3]) {
      h.fold = f;
      const { container } = mount();
      const panels = Array.from(
        container.querySelectorAll<HTMLElement>(
          ".mainmenu > li > .nd-list",
        ),
      );
      const flipped = panels.map((p) =>
        p.classList.contains("nd-list--flip"),
      );
      // 恰好最后一个是 flip，其余都不是
      expect(flipped.filter(Boolean).length, `fold=${f}`).toBe(1);
      expect(flipped[flipped.length - 1], `fold=${f}`).toBe(true);
      // flip 的那个面板确实是「更多」的
      const moreLi = container.querySelector(
        ".mainmenu > li:last-child",
      )!;
      expect(
        moreLi.querySelector(":scope > .nd-list")?.classList.contains(
          "nd-list--flip",
        ),
      ).toBe(true);
      cleanup();
    }
  });
});
