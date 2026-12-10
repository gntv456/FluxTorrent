import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { usePresence } from "@/lib/hooks/use-presence";

/**
 * 浮层离场（usePresence，2026-12-10 第七轮遗留清偿）：主题 / 语言下拉原先
 * `{open ? 节点 : null}` 条件渲染，关闭那一帧节点就被移除，CSS 写不了离场。
 * hook 把「是否渲染」与「是否打开」拆开。钉住四条时序：
 *  1. 打开即挂载；关闭后先进「关闭中」（节点仍在），超时后才卸载；
 *  2. 关闭后立刻重开：不被旧定时器卸掉（否则面板开着开着消失）；
 *  3. 离场动画播完（onExit）就提前卸载；子元素冒泡上来的 animationend 不算；
 *  4. reduced-motion 下 animationend 可能不触发——超时兜底一定卸载，关得掉。
 *
 * 用 renderHook 直测回调，不经 DOM 事件：jsdom 里 React 的 onAnimationEnd
 * 收不到合成事件（fireEvent.animationEnd 与手工 new Event 都打不到），
 * 首版用 DOM 事件写这条用例连栽四轮、一度误判成 hook 的 bug。真实浏览器里
 * 的 animationend 由 scripts 的动效检查（motion_check）在最终镜像上验证。
 */

const ev = (same: boolean) =>
  ({
    target: same ? "panel" : "child",
    currentTarget: "panel",
  }) as unknown as Parameters<ReturnType<typeof usePresence>["onExit"]>[0];

/** 按初始开关挂 hook；返回改开关的 rerender。 */
const mount = (open: boolean, ms = 160) =>
  renderHook(({ open }: { open: boolean }) => usePresence(open, ms), {
    initialProps: { open },
  });

describe("usePresence（浮层离场动画的挂载时序）", () => {
  it("打开即挂载；关闭后先进关闭中，超时后才卸载", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = mount(false);
      expect(result.current.mounted).toBe(false);

      rerender({ open: true });
      expect(result.current.mounted).toBe(true);
      expect(result.current.closing).toBe(false);

      rerender({ open: false });
      expect(result.current.mounted).toBe(true); // 还在
      expect(result.current.closing).toBe(true); // 关闭中

      act(() => {
        vi.advanceTimersByTime(170);
      });
      expect(result.current.mounted).toBe(false); // 超时后卸载
      expect(result.current.closing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("关闭后立刻重开：不被旧定时器卸掉", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = mount(true);
      rerender({ open: false });
      expect(result.current.closing).toBe(true);
      // 还没到超时就重开
      act(() => {
        vi.advanceTimersByTime(50);
      });
      rerender({ open: true });
      expect(result.current.closing).toBe(false);
      // 旧定时器的到期时间已过，节点必须还在
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(result.current.mounted).toBe(true);
      expect(result.current.closing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("离场动画播完就提前卸载；子元素冒泡的不算", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = mount(true, 10000);
      rerender({ open: false });
      expect(result.current.closing).toBe(true);

      // 子元素冒泡的 animationend：不能提前卸载
      act(() => {
        result.current.onExit(ev(false));
      });
      expect(result.current.mounted).toBe(true);

      // 面板自己的 animationend：立刻卸载（远早于 10 秒的超时兜底）
      act(() => {
        result.current.onExit(ev(true));
      });
      expect(result.current.mounted).toBe(false);
      expect(result.current.closing).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("打开状态下收到 animationend 不会误卸载", () => {
    // 入场动画播完也会冒 animationend：此时不能把面板卸掉
    const { result } = mount(true);
    act(() => {
      result.current.onExit(ev(true));
    });
    expect(result.current.mounted).toBe(true);
  });

  it("一直收不到 animationend 也会超时卸载（关得掉）", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = mount(true);
      rerender({ open: false });
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(result.current.mounted).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
