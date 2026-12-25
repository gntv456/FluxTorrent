import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { useState, type RefObject } from "react";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { useFocusTrap } from "@/lib/use-focus-trap";

/**
 * 焦点陷阱（lib/use-focus-trap.ts）——被 Modal / BottomSheet / 抽屉 / 命令面板
 * 等 9 处弹层复用，此前零测试。2026-12-18 HIG 模态审查抽卡弹窗实测：Tab 12 次
 * 只有 2 次留在弹窗内，第 3 下就穿到遮罩背后的页面导航（WCAG 2.1.2 无键盘陷阱）。
 *
 * 这里钉四件事：
 *   1. 默认模式：打开即聚焦第一个可聚焦控件，Tab 到末尾回绕到开头；
 *   2. focusPanel 模式（刮刮乐中奖层 / 十连结果 / 抽卡弹窗）：初始聚焦落面板本身
 *      （tabIndex=-1，读屏先播报标题），Tab 从面板进第一个控件，末尾同样回绕；
 *   3. Shift+Tab 从开头回绕到末尾（反向也圈得住）；
 *   4. 关闭后焦点归还给打开前的元素。
 */

const active = () => (document.activeElement?.textContent ?? "").trim();

// jsdom 不做布局，offsetParent 恒为 null——而 useFocusTrap 用它过滤不可见控件
// （浏览器里这是必要的：跳过 display:none 的按钮）。不补这个桩，items() 在测试里
// 永远是空集，初始聚焦与回绕都测不到。只在本文件补，不动全局 setup。
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get() {
      return this.isConnected ? document.body : null;
    },
  });
});

function Dialog({
  open,
  focusPanel,
  onClose,
}: {
  open: boolean;
  focusPanel?: boolean;
  onClose: () => void;
}) {
  const ref = { current: null as HTMLElement | null };
  useFocusTrap(open, ref as RefObject<HTMLDivElement | null>, {
    focusPanel,
  });
  if (!open) return null;
  return (
    <div
      ref={ref as RefObject<HTMLDivElement>}
      role="dialog"
      aria-modal="true"
      aria-label="测试弹窗"
      tabIndex={-1}
    >
      <button type="button">弹窗甲</button>
      <button type="button">弹窗乙</button>
      <button type="button" onClick={onClose}>
        关闭
      </button>
    </div>
  );
}

function Page({
  focusPanel,
  initialOpen = false,
}: {
  focusPanel?: boolean;
  initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        页面触发按钮
      </button>
      <Dialog
        open={open}
        focusPanel={focusPanel}
        onClose={() => setOpen(false)}
      />
      <a href="#after">弹窗之后的页面链接</a>
    </>
  );
}

function BusyClosePage() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        保存期间暂时禁用的触发按钮
      </button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setBusy(true);
          setTimeout(() => setBusy(false), 80);
        }}
      />
    </>
  );
}

afterEach(cleanup);

describe("useFocusTrap", () => {
  it("默认模式：打开聚焦首个控件，Tab 到末尾回绕、不穿到页面", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: "页面触发按钮" }));
    // effect 已把焦点放在第一个控件上
    expect(active()).toBe("弹窗甲");
    await user.tab();
    expect(active()).toBe("弹窗乙");
    await user.tab();
    expect(active()).toBe("关闭");
    // 末尾 → 回绕到开头（而不是走到「弹窗之后的页面链接」）
    await user.tab();
    expect(active()).toBe("弹窗甲");
  });

  it("Shift+Tab 从开头回绕到末尾", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: "页面触发按钮" }));
    expect(active()).toBe("弹窗甲");
    await user.tab({ shift: true });
    expect(active()).toBe("关闭");
  });

  it("focusPanel 模式：初始聚焦落面板本身，Tab 进首个控件", async () => {
    const user = userEvent.setup();
    render(<Page focusPanel />);
    await user.click(screen.getByRole("button", { name: "页面触发按钮" }));
    const dlg = screen.getByRole("dialog");
    expect(document.activeElement).toBe(dlg);
    await user.tab();
    expect(active()).toBe("弹窗甲");
  });

  it("关闭后焦点归还打开前的元素", async () => {
    const user = userEvent.setup();
    render(<Page focusPanel />);
    const trigger = screen.getByRole("button", { name: "页面触发按钮" });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("触发按钮关闭时尚 disabled：恢复可用后补还焦点", async () => {
    const user = userEvent.setup();
    render(<BusyClosePage />);
    const trigger = screen.getByRole("button", {
      name: "保存期间暂时禁用的触发按钮",
    });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "关闭" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toBeDisabled();
    await waitFor(() => expect(trigger).toBeEnabled());
    await waitFor(() => expect(trigger).toHaveFocus(), { timeout: 1000 });
  });

  it("卸载时取消尚未成功的焦点归还定时器", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const { unmount } = render(<BusyClosePage />);
    const trigger = screen.getByRole("button", {
      name: "保存期间暂时禁用的触发按钮",
    });
    const user = userEvent.setup();
    await user.click(trigger);
    await user.click(
      screen.getByRole("button", { name: "关闭" }),
    );
    await waitFor(() => expect(trigger).toBeDisabled());
    const callsBeforeUnmount = clearSpy.mock.calls.length;
    unmount();
    expect(clearSpy.mock.calls.length).toBeGreaterThan(callsBeforeUnmount);
    clearSpy.mockRestore();
  });
});
