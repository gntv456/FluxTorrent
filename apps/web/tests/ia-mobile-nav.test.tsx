/** 2026-12-22 IA 优化：移动导航两处行为回归——
 *  1) 快捷宫格跟随模块开关（关闭模块不再露死入口）；
 *  2) 抽屉底部提供语言切换（单语站关闭时不渲染）。 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/hooks/use-scroll-edge", () => ({
  useScrollEdge: () => "",
}));

import { MobileQuickGrid } from "@/components/mobile-home-quick-grid";
import { NavDrawer } from "@/components/nav-drawer";
import { defaultNav } from "@/lib/nav-menu";
import { zhCN } from "@/i18n/zh-CN";

const built = defaultNav({
  nav: zhCN.nav,
  tabbar: zhCN.tabbar,
  currency: "魔力",
  modules: () => true,
  customItems: [],
});

afterEach(cleanup);

describe("移动首页快捷宫格：模块开关过滤", () => {
  it("全开：8 项（聊天室 + 7 链接）", () => {
    const { container } = render(<MobileQuickGrid onChat={() => {}} />);
    expect(container.querySelectorAll(".mhome-quick__item").length).toBe(8);
  });

  it("关闭 shoutbox / bank / games / forums：对应入口消失，恒在项保留", () => {
    const { container } = render(
      <MobileQuickGrid
        onChat={() => {}}
        mods={{ shoutbox: false, bank: false, games: false, forums: false }}
      />,
    );
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) =>
      a.getAttribute("href"),
    );
    expect(hrefs).not.toContain("/bank");
    expect(hrefs).not.toContain("/games");
    expect(hrefs).not.toContain("/forums");
    expect(hrefs).toContain("/top");
    expect(container.querySelector(".mhome-quick__item.is-live")).toBeNull();
    expect(container.querySelectorAll(".mhome-quick__item").length).toBe(4);
  });
});

describe("移动抽屉：语言切换入口", () => {
  it("站点开启语言切换：抽屉底部渲染语言切换器", async () => {
    render(
      <NavDrawer
        open
        onClose={() => {}}
        primary={built.primary}
        groups={built.groups}
        summary={null}
        locale="zh-CN"
        localeSwitcherEnabled
      />,
    );
    await waitFor(() =>
      expect(document.body.querySelector(".navdrawer__foot")).toBeTruthy(),
    );
    expect(
      document.body.querySelector(".navdrawer__foot .langmenu__trigger"),
    ).toBeTruthy();
  });

  it("单语站关闭：不渲染语言切换器，主题切换仍在", async () => {
    render(
      <NavDrawer
        open
        onClose={() => {}}
        primary={built.primary}
        groups={built.groups}
        summary={null}
        locale="zh-CN"
        localeSwitcherEnabled={false}
      />,
    );
    await waitFor(() =>
      expect(document.body.querySelector(".navdrawer__foot")).toBeTruthy(),
    );
    expect(
      document.body.querySelector(".navdrawer__foot .langmenu__trigger"),
    ).toBeNull();
    // 主题切换仍在（footer 里至少有一个按钮）
    expect(
      document.body.querySelector(".navdrawer__foot button"),
    ).toBeTruthy();
  });
});
