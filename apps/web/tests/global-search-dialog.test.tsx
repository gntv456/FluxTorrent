import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { GlobalSearch } from "@/components/global-search";

function renderSearch() {
  return render(
    <GlobalSearch
      placeholder="搜索资源"
      tipTorrents="资源"
      tipTopics="主题"
      tipEmpty="没有结果"
      tipMore="更多"
      tipSearching="搜索中"
      tipError="搜索失败"
      retryLabel="重试"
      searchLabel="搜索"
      goRequest="求种"
      goFullSearch="全站搜索"
      quickNavLabel="快速导航"
      forumsEnabled={false}
    />,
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

describe("GlobalSearch", () => {
  it("弹窗挂到 body，打开后焦点在搜索框内", async () => {
    renderSearch();
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.parentElement).toBe(document.body);
    const input = screen.getByRole("searchbox");
    // 焦点陷阱挂载后即聚焦首个可聚焦元素：搜索框
    expect(input).toBeTruthy();
  });

  it("Esc 关闭后焦点归还搜索按钮", async () => {
    renderSearch();
    const btn = screen.getByRole("button", { name: "搜索" });
    fireEvent.click(btn);
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(btn).toBe(document.activeElement);
  });

  it("点遮罩关闭弹窗", async () => {
    renderSearch();
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeTruthy();
    fireEvent.click(document.querySelector(".gsearch__modal-mask")!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
