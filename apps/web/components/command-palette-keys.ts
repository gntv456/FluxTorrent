"use client";

/**
 * 导航命令面板的键盘接线（2026-12-12）：Ctrl/⌘+K 全局唤起，
 * 面板打开期间的 ↑↓ / Enter / Esc / Tab（焦点陷阱）。
 *
 * 从 command-palette.tsx 拆出，组件本体只留渲染。全部走 window 级监听，
 * 面板内只有一个输入框，事件一定会冒泡到 window。
 */

import { useEffect } from "react";

const QUICK_NAV = "flux:quick-nav";
export function openQuickNav(origin: HTMLElement | null) {
  window.dispatchEvent(new CustomEvent(QUICK_NAV, { detail: origin }));
}

/** 全局 Ctrl/⌘+K 开关面板（输入框内也生效，并抢掉浏览器地址栏快捷键） */
export function usePaletteToggle(onToggle: (origin?: HTMLElement) => void) {
  useEffect(() => {
    const fromSearch = (e: Event) => onToggle((e as CustomEvent).detail);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.target instanceof Element &&
          e.target.closest('[role="dialog"]:not(.cp-panel)')) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        onToggle();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(QUICK_NAV, fromSearch);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(QUICK_NAV, fromSearch);
    };
  }, [onToggle]);
}

export type PaletteKeysArgs = {
  open: boolean;
  onMove: (delta: 1 | -1) => void;
  onPick: () => void;
  onClose: () => void;
  onTrapTab: () => void;
};

/** 面板打开期间的按键：Esc 关闭、Tab 焦点陷阱、↑↓ 换选中、Enter 打开 */
export function usePaletteKeys({
  open,
  onMove,
  onPick,
  onClose,
  onTrapTab,
}: PaletteKeysArgs) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // 中文、日文输入法选词的回车不应跳走。
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Tab") {
        e.preventDefault();
        onTrapTab();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        onMove(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        onMove(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onPick();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // 回调任一变化都重绑：onPick 闭包随选中项/过滤结果变，不能停在首次挂载的那份
  }, [open, onMove, onPick, onClose, onTrapTab]);
}

/** 面板打开时下一帧聚焦输入框（滚动锁由调用方接 useBodyScrollLock） */
export function usePaletteFocus(
  open: boolean,
  inputRef: React.RefObject<HTMLInputElement | null>,
) {  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open, inputRef]);
}
