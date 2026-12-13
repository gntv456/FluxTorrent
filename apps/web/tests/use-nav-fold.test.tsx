import { describe, expect, it, afterEach, vi } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
import { useNavFold } from "@/lib/hooks/use-nav-fold";

/** useNavFold（2026-12-13）：顶栏量尺「什么时候量、量到什么」。
 *
 *  jsdom 没有布局，所以把「量尺每个子项多宽」「容器多宽」用 mock 喂进去，
 *  测 hook 是否把读数原样交给 foldCount、并在该重量的时候重量。
 *  算术本身由 tests/nav-overflow.test.ts 覆盖；真实宽度下由浏览器实测覆盖。
 *  （此前这个文件一行都没被单测执行过——nav-fold-render 把它整个 mock 掉了。）
 *
 *  ⚠ 必须通过宿主组件挂 ref：ref 回调在提交阶段执行、早于 useEffect，这才是
 *    MainMenu 的时序，effect 里才拿得到元素、监听才建得起来。 */

/** 可手动触发的假 ResizeObserver：fire() 模拟容器变化 */
function installRO() {
  const made: FakeRO[] = [];
  class FakeRO {
    targets: Element[] = [];
    private cb: () => void;
    constructor(cb: () => void) {
      this.cb = cb;
      made.push(this);
    }
    observe(el: Element) {
      this.targets.push(el);
    }
    unobserve() {}
    disconnect() {
      this.targets = [];
    }
    /** 触发这个观察者的回调（= 真实浏览器里「被观察的元素尺寸变了」） */
    fire() {
      this.cb();
    }
  }
  vi.stubGlobal("ResizeObserver", FakeRO);
  return {
    made,
    observed: () => made.flatMap((i) => i.targets),
    fire: () => {
      for (const i of made) i.fire();
    },
  };
}

/** 一组可变的布局读数：测试中途改它，模拟窗口缩放 / 换语言 */
const layout = { container: 481 };

/** 宿主：结构与 MainMenu 一致——容器里放「量尺」和「菜单」，fold 渲染到 data-fold */
function Host({ widths }: { widths: number[] }) {
  const { fold, measureRef, menuRef } = useNavFold([]);
  return (
    <div
      ref={(el) => {
        if (!el) return;
        Object.defineProperty(el, "clientWidth", {
          configurable: true,
          get: () => layout.container,
        });
      }}
    >
      <div ref={measureRef} data-testid="ruler">
        {widths.map((w, i) => (
          <span
            key={i}
            ref={(el) => {
              if (!el) return;
              Object.defineProperty(el, "getBoundingClientRect", {
                configurable: true,
                value: () => ({ width: w }),
              });
            }}
          />
        ))}
      </div>
      <ul ref={menuRef} data-testid="menu" />
      <output data-testid="fold">{fold}</output>
    </div>
  );
}

const foldOf = (c: HTMLElement) =>
  Number(c.querySelector('[data-testid="fold"]')?.textContent);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  layout.container = 481;
});

// 日文实测：六项 73/103/121/121/58/91、gap 2。容器 481（@1024）⇒ 收 2；
// 630（@1279）⇒ 不收。简体六项合计 442，容器 505 ⇒ 不收。
const JA = [73, 103, 121, 121, 58, 91];
const ZH = [58, 58, 91, 91, 58, 76];

describe("useNavFold：测量与 fold", () => {
  it("放得下时不收（简体：442 ≤ 505）", () => {
    installRO();
    layout.container = 505;
    const { container } = render(<Host widths={ZH} />);
    expect(foldOf(container)).toBe(0);
  });

  it("放不下时按读数收（日文 @1024 ⇒ 2）", () => {
    installRO();
    layout.container = 481;
    const { container } = render(<Host widths={JA} />);
    expect(foldOf(container)).toBe(2);
  });

  it("量尺只有一项（光杆「更多」）⇒ 0", () => {
    installRO();
    const { container } = render(<Host widths={[91]} />);
    expect(foldOf(container)).toBe(0);
  });

  it("没有 ResizeObserver（极老内核）时不抛错，首测结果仍生效", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    layout.container = 481;
    const { container } = render(<Host widths={JA} />);
    expect(foldOf(container)).toBe(2);
  });

  it("观察的是菜单的容器（可用宽度来自它）和量尺本身", () => {
    const ro = installRO();
    const { container } = render(<Host widths={JA} />);
    const root = container.firstElementChild!;
    expect(ro.observed()).toContain(root);
    expect(ro.observed()).toContain(
      container.querySelector('[data-testid="ruler"]'),
    );
    // 菜单自己不需要观察：它的宽度跟着容器走
    expect(ro.observed()).not.toContain(
      container.querySelector('[data-testid="menu"]'),
    );
  });

  it("容器变窄/变宽：ResizeObserver 回调触发重量，可增可减", () => {
    const ro = installRO();
    layout.container = 630;
    const { container } = render(<Host widths={JA} />);
    expect(foldOf(container)).toBe(0);
    act(() => {
      layout.container = 481; // 拖到 1024
      ro.fire();
    });
    expect(foldOf(container)).toBe(2);
    act(() => {
      layout.container = 1200; // 再拖宽
      ro.fire();
    });
    expect(foldOf(container)).toBe(0);
  });

  it("卸载时断开监听（不留 ResizeObserver）", () => {
    const ro = installRO();
    const { unmount } = render(<Host widths={JA} />);
    expect(ro.made.length).toBeGreaterThan(0);
    expect(ro.observed().length).toBeGreaterThan(0);
    unmount();
    expect(ro.observed().length).toBe(0);
  });

  it("字体就绪后会再量一次（web font 晚到 ⇒ 项变宽 ⇒ 要多收）", async () => {
    const ro = installRO();
    // 渲染之前就把 document.fonts 换成受控的 promise：hook 在挂载的 effect 里
    // 就会读 document.fonts.ready，晚了 mock 就不被它等到
    let itemW = 40; // 字体未到：各项偏窄，放得下
    let resolveFonts: () => void = () => {};
    const ready = new Promise<void>((r) => {
      resolveFonts = r;
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { ready },
    });
    try {
      const { container } = render(<Host widths={JA} />);
      // 把量尺项的宽度换成受控 getter（Host 里 ref 给的是固定值）
      for (const s of container.querySelectorAll<HTMLElement>(
        '[data-testid="ruler"] > span',
      )) {
        Object.defineProperty(s, "getBoundingClientRect", {
          configurable: true,
          value: () => ({ width: itemW }),
        });
      }
      // 先让 hook 按「字体未到」的宽度量一次
      act(() => {
        itemW = 40;
        ro.fire();
      });
      expect(foldOf(container)).toBe(0);
      // 字体到了：每项变宽，6×121 + 间隙 > 481 ⇒ 要多收
      itemW = 121;
      await act(async () => {
        resolveFonts();
        await ready;
      });
      expect(foldOf(container)).toBe(2);
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });
});
