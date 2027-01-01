import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { SwTenModal } from "@/components/game/sw-panels";
import { ScratchWinModal } from "@/components/game/scratch-win-modal";
import { PetCustom } from "@/components/game/pet-pen";
import { GameToast } from "@/components/game/game-kit-feedback";

// 娱乐屋弹窗（十连结果 / 刮刮乐中奖层 / 宠物档案）第一轮清点时的
// 问题：都直接渲染在路由节点里，没 createPortal 到 body。路由里的
// transform/filter 会把 fixed 限制成「相对局部盒」，层级也可能被容器
// 约束——修法是挂到 body，并给遮罩层锁 body 滚动。这里钉住这两点。
afterEach(cleanup);

it("十连结果层挂到 body，关闭后从页面移除", () => {
  const onClose = vi.fn();
  const { rerender } = render(
    <SwTenModal
      open
      title="十连结果"
      rows={[{ label: "大吉", net: 100 }]}
      totalLabel="合计 {net}"
      onClose={onClose}
    />,
  );
  const dialog = screen.getByRole("dialog");
  expect(dialog.parentElement?.parentElement).toBe(document.body);
  expect(document.body.style.overflow).toBe("hidden");
  rerender(
    <SwTenModal
      open={false}
      title="十连结果"
      rows={[]}
      totalLabel="合计 {net}"
      onClose={onClose}
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.body.style.overflow).toBe("");
});

it("十连结果层：Esc 与关闭按钮都走 onClose", () => {
  const onClose = vi.fn();
  render(
    <SwTenModal
      open
      title="十连结果"
      rows={[]}
      totalLabel="合计 {net}"
      onClose={onClose}
    />,
  );
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("刮刮乐中奖层挂到 body，遮罩点击与 Esc 关闭", () => {
  const onClose = vi.fn();
  render(
    <ScratchWinModal
      open
      kind="win"
      title="中奖"
      desc="手气不错"
      amount="+100"
      againLabel="再刮一张"
      tenLabel="十连"
      closeLabel="关闭"
      onAgain={() => {}}
      onTen={() => {}}
      onClose={onClose}
    />,
  );
  const dialog = screen.getByRole("dialog");
  expect(dialog.parentElement?.parentElement).toBe(document.body);
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.click(dialog);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(dialog.parentElement!);
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("宠物档案挂到 body，✕ 有关闭名，Esc 关闭", () => {
  const onClose = vi.fn();
  render(
    <PetCustom
      status={{
        species: "slime",
        name: "小福",
        level: 1,
        exp: 0,
        exp_to_next: 100,
        hunger: 80,
        energy: 100,
        pending: 0,
        yield_permille: 100,
        feed_cost: 10,
        digest_per_hour: 1,
        max_level: 10,
      }}
      onClose={onClose}
      onSaved={() => {}}
    />,
  );
  const dialog = screen.getByRole("dialog");
  expect(dialog.parentElement?.parentElement).toBe(document.body);
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("游戏浮层提示抬到 --z-toast 层，不落在弹窗遮罩之下", () => {
  render(
    <GameToast
      message={{ kind: "win", text: "收获成功" }}
      onDone={() => {}}
    />,
  );
  const toast = screen.getByRole("status");
  expect(toast.className).toContain("z-[var(--z-toast)]");
  expect(toast.className).not.toMatch(/\bz-50\b/);
});
