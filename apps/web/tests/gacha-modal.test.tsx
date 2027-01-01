import { cleanup, fireEvent, render, screen, waitFor }
  from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Modal } from "@/components/gacha/gacha-modal";

function renderModal(open: boolean, onClose = vi.fn()) {
  return render(
    <Modal
      open={open}
      kind="rules"
      title="抽卡规则"
      onClose={onClose}
      closeLabel="关闭"
      closeText="我知道了"
    >
      <p>规则正文</p>
    </Modal>,
  );
}

// jsdom 不做布局，offsetParent 恒为 null；useFocusTrap 用它过滤不可见控件。
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get() {
      return this.isConnected ? document.body : null;
    },
  });
});

afterEach(cleanup);

describe("gacha Modal", () => {
  it("打开时锁 body 滚动，关闭后还原", async () => {
    document.body.style.overflow = "auto";
    const { rerender } = renderModal(true);
    expect(document.body.style.overflow).toBe("hidden");
    rerender(
      <Modal
        open={false}
        kind="rules"
        title="抽卡规则"
        onClose={() => {}}
        closeLabel="关闭"
        closeText="我知道了"
      >
        <p>规则正文</p>
      </Modal>,
    );
    await waitFor(() => expect(document.body.style.overflow).toBe("auto"));
    document.body.style.overflow = "";
  });

  it("关闭态 inert + aria-hidden，打开态可访问", () => {
    const { rerender } = renderModal(true);
    const dialog = screen.getByRole("dialog", { name: "抽卡规则" });
    expect(dialog).toBeVisible();
    rerender(
      <Modal
        open={false}
        kind="rules"
        title="抽卡规则"
        onClose={() => {}}
        closeLabel="关闭"
        closeText="我知道了"
      >
        <p>规则正文</p>
      </Modal>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Esc 与关闭按钮都触发 onClose", () => {
    const onClose = vi.fn();
    renderModal(true, onClose);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
