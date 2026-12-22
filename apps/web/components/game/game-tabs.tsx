"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";

/**
 * 游戏页 tab 状态，与 URL `?tab=` 同步（2026-12-22 IA 第四轮）。
 * 此前各游戏页都是裸 useState——「记录」tab 不可分享、刷新回到「游玩」、
 * 浏览器返回键直接退出整页。现在 tab 落在地址栏：
 *   - 初值：挂载后读 `?tab=`（合法值才用，否则 fallback）——不用
 *     useSearchParams，它会要求调用方包 Suspense（同 shj-atlas 口径）；
 *   - 写回：window.history.replaceState（同 request-board/torrent-manage
 *     口径）。⚠️ 不能用 next 的 router.replace：它是一次真导航，会触发
 *     RSC 往返并把整个游戏页重挂载（实测 domKept=false / rsc 往返 1 次），
 *     动画与 useRef 里的幂等键全丢。replaceState 只改地址栏、不堆历史。
 * 调用方形态与 useState 一致：`const [tab, setTab] = useGameTab(["play", "records"])`
 * —— 第一个元素是默认 tab（地址栏没有 ?tab= 时回落它），在 `useState("play")`
 * 的位置一行换一行；T 从数组推断为整个联合，后面 `tab === "records"` 不收窄。
 */
export function useGameTab<T extends string>(
  tabs: readonly [T, ...T[]],
): [T, (k: string) => void] {
  // 调用方每次渲染都传新的数组字面量——用 ref 钉住首值，避免 effect 反复重绑
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const fallback = tabs[0];
  const [tab, setTabState] = useState<T>(fallback);
  // 挂载后对齐地址栏（SSR 阶段没有 window，首帧按 fallback 渲染）
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q && q !== tab && tabsRef.current.includes(q as T)) {
      setTabState(q as T);
    }
    // 只在挂载时读一次；tab 不进依赖（否则每次切换都重读地址栏）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 浏览器前进/后退（站内其它页导航回来）跟回：replaceState 不触发 popstate
  useEffect(() => {
    const onPop = () => {
      const q = new URLSearchParams(window.location.search).get("tab");
      const next =
        q && tabsRef.current.includes(q as T) ? (q as T) : fallback;
      setTabState((cur) => (cur === next ? cur : next));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [fallback]);
  const setTab = (k: string) => {
    setTabState(k as T);
    const url = new URL(window.location.href);
    if (k === fallback) url.searchParams.delete("tab");
    else url.searchParams.set("tab", k);
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + (url.search ? url.search : ""),
    );
  };
  return [tab, setTab];
}

/**
 * 游戏页顶部的切换标签条（样图手机版结构：每个游戏是「主玩法 + 子页」
 * 的 tab 形态，不是把所有区块平铺在一页）。
 * 受控组件：tab 状态由页面持有（切 tab 时常要停动画/懒加载）。
 */
export function GameTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: string; label: string; icon?: string }[];
  active: string;
  onChange: (key: string) => void;
}) {
  const { dict } = useI18n();
  return (
    <nav className="gtabs" aria-label={dict.review.ariaTabList}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          className={`gtab${active === t.key ? " on" : ""}`}
          aria-current={active === t.key ? "page" : undefined}
          onClick={() => onChange(t.key)}
        >
          {t.icon && (
            <span aria-hidden className="gtab-ic">
              {t.icon}
            </span>
          )}
          {t.label}
        </button>
      ))}
    </nav>
  );
}
