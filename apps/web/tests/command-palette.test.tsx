/** CommandPalette（⌘K 导航命令面板）回归：
 *  钉住核心可用性契约——
 *  1) Ctrl+K 唤起、Esc 关闭；
 *  2) 输入过滤（大小写不敏感、空格分词 AND）；
 *  3) ↑↓ 改变选中、Enter 跳转（router.push）；
 *  4) 无匹配显示空态；
 *  5) 同 href 去重。 */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

import { CommandPalette } from "@/components/command-palette";
import type { PaletteSection } from "@/components/command-palette-core";

const sections: PaletteSection[] = [
  {
    group: "导航",
    items: [
      { href: "/", label: "首页" },
      { href: "/torrents", label: "资源库" },
    ],
  },
  {
    group: "福利",
    items: [
      { href: "/shop", label: "商城", keywords: "shop store 憨豆" },
      { href: "/checkin", label: "每日签到" },
      { href: "/torrents", label: "资源库（重复）" },
    ],
  },
];

function renderPalette() {
  return render(
    <CommandPalette
      sections={sections}
      openLabel="快速导航"
      placeholder="搜索页面 / 功能入口…"
      emptyText="没有匹配的入口"
      hintNavigate="选择"
      hintOpen="打开"
      hintClose="关闭"
      triggerHint="Ctrl K"
      triggerHintMac="⌘ K"
    />,
  );
}

function pressCtrlK() {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
}

beforeEach(() => push.mockReset());
afterEach(cleanup);

describe("CommandPalette", () => {
  it("Ctrl+K 唤起面板，Esc 关闭", async () => {
    renderPalette();
    expect(screen.queryByRole("dialog")).toBeNull();
    pressCtrlK();
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("同 href 去重（资源库只出现一次）", async () => {
    renderPalette();
    pressCtrlK();
    await screen.findByRole("dialog");
    expect(screen.getAllByText("资源库").length).toBe(1);
  });

  it("输入过滤命中（英文关键词 shop → 商城）", async () => {
    renderPalette();
    pressCtrlK();
    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "shop" } });
    await waitFor(() => {
      expect(screen.getByText("商城")).toBeTruthy();
      expect(screen.queryByText("每日签到")).toBeNull();
    });
  });

  it("无匹配显示空态", async () => {
    renderPalette();
    pressCtrlK();
    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "zzz-nothing" } });
    await waitFor(() => expect(screen.getByText("没有匹配的入口")).toBeTruthy());
  });

  it("↓ 改变选中，Enter 跳转到对应 href", async () => {
    renderPalette();
    pressCtrlK();
    await screen.findByRole("dialog");
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toBe("/torrents");
  });

  it("关键词别名命中（英文 rank → 排行）", async () => {
    render(
      <CommandPalette
        sections={[
          {
            group: "导航",
            items: [{ href: "/top", label: "排行", keywords: "rank 排行" }],
          },
        ]}
        openLabel="快速导航"
        placeholder="搜索"
        emptyText="无"
        hintNavigate="选"
        hintOpen="开"
        hintClose="关"
        triggerHint="Ctrl K"
      />,
    );
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("combobox");
    fireEvent.change(input, { target: { value: "rank" } });
    await waitFor(() => expect(screen.getByText("排行")).toBeTruthy());
  });

  it("空格分词多词 AND：两个词都要命中", async () => {
    renderPalette();
    pressCtrlK();
    const input = await screen.findByRole("combobox");
    // 「签到」在 label、「checkin」在 href——跨字段 AND
    fireEvent.change(input, { target: { value: "签到 checkin" } });
    await waitFor(() => expect(screen.getByText("每日签到")).toBeTruthy());
    expect(screen.queryByText("商城")).toBeNull();
  });

  it("打开时锁 body 滚动，关闭后还原", async () => {
    document.body.style.overflow = "auto";
    renderPalette();
    pressCtrlK();
    await screen.findByRole("dialog");
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(document.body.style.overflow).toBe("auto"),
    );
    document.body.style.overflow = "";
  });

  it("焦点陷阱：面板内按 Tab 不离开输入框", async () => {
    renderPalette();
    pressCtrlK();
    const input = (await screen.findByRole("combobox")) as HTMLInputElement;
    // 聚焦走 requestAnimationFrame，须等一帧
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(input);
  });

  it("结果收窄时选中项夹回有效范围，Enter 仍打开可见项", async () => {
    renderPalette();
    pressCtrlK();
    await screen.findByRole("dialog");
    // 选到最后一项（签到），再把结果收窄到只剩商城
    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "ArrowDown" });
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "shop" } });
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(push.mock.calls[0][0]).toBe("/shop");
  });
});
