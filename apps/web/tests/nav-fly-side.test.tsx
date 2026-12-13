import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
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

vi.mock("@/lib/hooks/use-nav-fold", async (importOriginal) => {
  type Mod = typeof import("@/lib/hooks/use-nav-fold");
  const orig = await importOriginal<Mod>();
  return {
    ...orig,
    useNavFold: () => ({
      fold: 0,
      measureRef: () => {},
      menuRef: () => {},
    }),
  };
});

import { NavDropList } from "@/components/nav-dropdown";
import type { NavNode } from "@/lib/nav-tree";

/** 子层弹出方向（2026-12-13）：按真实位置判，不按「是不是最后一项」。
 *
 *  背景：CSS 原先让 nd-list--flip 面板「所有子层向左飞」，前提是「更多」
 *  是顶栏最右一项。顶栏收纳上线后宽屏下「更多」停在屏幕中间，它的子层
 *  仍向左弹（1280 宽下右边空着 616px）。现在方向由 DropRow 打开时量：
 *  向右弹会超出视口右缘才打 data-side="left"。
 *
 *  jsdom 没有布局，位置与宽度在这里打桩。 */

const leaf = (id: string): NavNode => ({
  id,
  label: id,
  href: `/${id}`,
  children: [],
});
const group = (id: string): NavNode => ({
  id,
  label: id,
  href: "",
  children: [leaf(`${id}-a`), leaf(`${id}-b`)],
});
const tree: NavNode = {
  id: "more",
  label: "更多",
  href: "",
  children: [group("resources"), group("economy"), leaf("faq")],
};

const never = () => false;
const noop = () => {};

function mount() {
  const utils = render(
    <NavDropList node={tree} active={never} onNavigate={noop} flip />,
  );
  // container 是 testing-library 包的外层 div；面板 <ul> 才是它的直接子元素
  const panel = utils.container.querySelector<HTMLElement>(
    ":scope > ul.nd-list",
  );
  if (!panel) throw new Error("panel not rendered");
  const rows = Array.from(
    panel.querySelectorAll<HTMLLIElement>(":scope > li.nd-has"),
  );
  const subs = Array.from(
    panel.querySelectorAll<HTMLElement>(
      ":scope > li.nd-has > .nd-list",
    ),
  );
  return { ...utils, panel, rows, subs };
}

/** 给第 i 行与其子面板打桩：行右缘在 rowRight，子面板宽 subW，视口宽 vw */
function stub(i: number, rowRight: number, subW: number, vw: number) {
  const { rows, subs } = mounted;
  vi.spyOn(rows[i], "getBoundingClientRect").mockReturnValue({
    right: rowRight,
    left: rowRight - 200,
    top: 0, bottom: 40, width: 200, height: 40,
    x: rowRight - 200, y: 0, toJSON: () => ({}),
  } as DOMRect);
  vi.spyOn(subs[i], "offsetWidth", "get").mockReturnValue(subW);
  vi.stubGlobal("innerWidth", vw);
}

let mounted: ReturnType<typeof mount>;
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("nav-dropdown 子层弹出方向", () => {
  it("行在屏幕中间、右边放得下：向右弹（不打 data-side）", () => {
    mounted = mount();
    stub(0, 664, 208, 1280); // 行右缘 664 + 子面板 208 = 872 < 1280
    fireEvent.pointerEnter(mounted.rows[0]);
    expect(mounted.rows[0].getAttribute("data-side")).toBeNull();
  });

  it("行贴近右缘、向右会出屏：向左弹（data-side=left）", () => {
    mounted = mount();
    stub(1, 1100, 208, 1280); // 1100 + 208 = 1308 > 1280
    fireEvent.pointerEnter(mounted.rows[1]);
    expect(mounted.rows[1].getAttribute("data-side")).toBe("left");
  });

  it("判成向左后再打开：不会因「已经在左边」翻回向右", () => {
    mounted = mount();
    stub(1, 1100, 208, 1280);
    fireEvent.pointerEnter(mounted.rows[1]);
    expect(mounted.rows[1].getAttribute("data-side")).toBe("left");
    // 第二次进入同一行（此刻子面板已向左定位）——必须仍是 left。
    // ⚠ 判据用「行右缘 + 子面板宽」，不读子面板自己的 left，所以与朝向无关。
    fireEvent.pointerEnter(mounted.rows[1]);
    expect(mounted.rows[1].getAttribute("data-side")).toBe("left");
  });

  it("视口变宽后重新打开：翻回向右（标记被摘掉）", () => {
    mounted = mount();
    stub(1, 1100, 208, 1280);
    fireEvent.pointerEnter(mounted.rows[1]);
    expect(mounted.rows[1].getAttribute("data-side")).toBe("left");
    fireEvent.pointerLeave(mounted.rows[1]);
    vi.restoreAllMocks();
    stub(1, 1100, 208, 1920); // 1100 + 208 = 1308 < 1920
    fireEvent.pointerEnter(mounted.rows[1]);
    expect(mounted.rows[1].getAttribute("data-side")).toBeNull();
  });

  it("方向逐行独立：一行向左不影响其它行", () => {
    mounted = mount();
    stub(0, 664, 208, 1280);
    stub(1, 1100, 208, 1280);
    fireEvent.pointerEnter(mounted.rows[0]);
    fireEvent.pointerEnter(mounted.rows[1]);
    expect(mounted.rows[0].getAttribute("data-side")).toBeNull();
    expect(mounted.rows[1].getAttribute("data-side")).toBe("left");
  });

  it("键盘聚焦同样判定（focus-within 展开）", () => {
    mounted = mount();
    stub(1, 1100, 208, 1280);
    fireEvent.focusIn(mounted.rows[1].querySelector("button")!);
    expect(mounted.rows[1].getAttribute("data-side")).toBe("left");
  });
});
