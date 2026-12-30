"use client";

import { useEffect, useRef } from "react";

/** 后台先于 window 的全站快捷键处理。两处输入框不能共用一个 ref：
 * 卸载抽屉时会把仍在的桌面输入框也清掉。 */
export function useAdminSearch(
  open: boolean, setOpen: (v: boolean) => void, enabled: boolean,
) {
  const desktop = useRef<HTMLInputElement>(null);
  const mobile = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!enabled) return;
    const fit = () => {
      const nav = desktop.current?.closest("nav");
      if (!nav?.offsetWidth) return;
      const room = innerHeight - nav.getBoundingClientRect().top - 12;
      nav.style.maxHeight = `${Math.max(180, room)}px`;
    };
    const header = desktop.current?.closest("nav")?.parentElement
      ?.previousElementSibling;
    const observer = typeof ResizeObserver === "undefined"
      ? null : new ResizeObserver(fit);
    if (header) observer?.observe(header);
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, { passive: true });
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
      observer?.disconnect();
    };
  }, [enabled]);
  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const resize = () => { if (mq.matches) setOpen(false); };
    mq.addEventListener("change", resize);
    return () => mq.removeEventListener("change", resize);
  }, [open, setOpen]);
  useEffect(() => {
    if (!enabled) return;
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || !(e.ctrlKey || e.metaKey) ||
          e.key.toLowerCase() !== "k") return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"]') &&
          !mobile.current) return;
      e.preventDefault();
      if (desktop.current?.offsetParent) desktop.current.focus();
      else if (mobile.current) mobile.current.focus();
      else {
        setOpen(true);
        requestAnimationFrame(() => mobile.current?.focus());
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, setOpen]);
  return { desktop, mobile };
}

/** 仅调整后台导航内部的滚动位置。 */
export function useCurrentTool(
  grouped: import("./admin-nav-groups").NavGroup[],
  tool: string,
  kwEmpty: boolean,
  setManualOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
) {
  const current = useRef<HTMLButtonElement>(null);
  const section = grouped.find(g => g.items.some(e => e.tab_key === tool))?.key;
  useEffect(() => {
    if (!section || !kwEmpty) return;
    setManualOpen(prev => prev[section] === false
      ? { ...prev, [section]: true } : prev);
    // 工具定位在导航高度更新之后进行。
    const reveal = () => {
      const el = current.current;
      const nav = el?.closest("nav");
      if (!el || !nav) return;
      const b = el.getBoundingClientRect();
      const n = nav.getBoundingClientRect();
      const search = nav.querySelector("input")?.getBoundingClientRect();
      const top = Math.max(n.top, search?.bottom ?? 0) + 12;
      const bottom = Math.min(n.bottom, window.innerHeight - 8);
      if (b.bottom > bottom || b.top < top) {
        nav.scrollTop += (b.top + b.bottom - top - bottom) / 2;
      }
    };
    const frame = requestAnimationFrame(reveal);
    const body = current.current?.closest("nav")?.lastElementChild;
    const observer = typeof ResizeObserver === "undefined"
      ? null : new ResizeObserver(reveal);
    if (body) observer?.observe(body);
    return () => { cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [tool, section, kwEmpty, setManualOpen]);
  return current;
}
