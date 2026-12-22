/** 2026-12-22 IA 第四轮：游戏页 tab 与 URL ?tab= 同步（useGameTab）。 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import { useGameTab } from "@/components/game/game-tabs";

// 写回走 window.history.replaceState（不是 next 的 router.replace——那是真导航，
// 会把整个游戏页重挂载）；用 spy 截调用参数
const replaceState = vi.spyOn(window.history, "replaceState");

afterEach(() => {
  window.history.replaceState(null, "", "/");
  replaceState.mockClear(); // 先重置地址再清 spy，别把 afterEach 自己那次带进下一个用例
});

describe("useGameTab（2026-12-22）", () => {
  it("默认 tab = 数组首项；地址栏没有 ?tab= 时不写 URL", async () => {
    window.history.replaceState(null, "", "/games/pet");
    replaceState.mockClear(); // 截掉上面这行 setup 自己的调用
    const { result } = renderHook(() => useGameTab(["play", "records"]));
    await waitFor(() => expect(result.current[0]).toBe("play"));
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("深链：带着 ?tab=records 进来，挂载后落到 records", async () => {
    window.history.replaceState(null, "", "/games/pet?tab=records");
    replaceState.mockClear(); // 截掉上面这行 setup 自己的调用
    const { result } = renderHook(() => useGameTab(["play", "records"]));
    await waitFor(() => expect(result.current[0]).toBe("records"));
  });

  it("非法 ?tab= 值回落默认，不抛错", async () => {
    window.history.replaceState(null, "", "/games/pet?tab=__nope__");
    replaceState.mockClear(); // 截掉上面这行 setup 自己的调用
    const { result } = renderHook(() => useGameTab(["play", "records"]));
    await waitFor(() => expect(result.current[0]).toBe("play"));
  });

  it("切换写回 URL（history.replaceState）；切回默认 tab 时摘掉 ?tab=", async () => {
    window.history.replaceState(null, "", "/games/pet");
    replaceState.mockClear(); // 截掉上面这行 setup 自己的调用
    const { result } = renderHook(() => useGameTab(["play", "records"]));
    await waitFor(() => expect(result.current[0]).toBe("play"));
    act(() => result.current[1]("records"));
    expect(result.current[0]).toBe("records");
    expect(replaceState.mock.calls.at(-1)?.[2]).toBe("/games/pet?tab=records");
    act(() => result.current[1]("play"));
    expect(result.current[0]).toBe("play");
    expect(replaceState.mock.calls.at(-1)?.[2]).toBe("/games/pet");
  });

  it("其它 query 参数在写回时保留", async () => {
    window.history.replaceState(null, "", "/games/pet?x=1&tab=pool");
    replaceState.mockClear(); // 截掉上面这行 setup 自己的调用
    const { result } = renderHook(() =>
      useGameTab(["play", "pool", "records"]),
    );
    await waitFor(() => expect(result.current[0]).toBe("pool"));
    act(() => result.current[1]("records"));
    expect(replaceState.mock.calls.at(-1)?.[2]).toBe(
      "/games/pet?x=1&tab=records",
    );
  });

  it("T 从数组推断为整个联合（页面里 tab === \"records\" 不被收窄）", async () => {
    window.history.replaceState(null, "", "/games/pet?tab=records");
    replaceState.mockClear(); // 截掉上面这行 setup 自己的调用
    const { result } = renderHook(() => useGameTab(["play", "records"]));
    await waitFor(() => {
      const t: "play" | "records" = result.current[0];
      expect(t === "records").toBe(true);
    });
  });
});
