"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

/** 焦点陷阱（ZT81 2026-10-02）。
 *
 * 此前 Modal / BottomSheet / 各弹层只有 `role="dialog"` + `aria-modal` + ESC 关闭，
 * 但**没有焦点圈定**：打开后 Tab 仍能走到遮罩后面的页面元素，也没有初始聚焦与
 * 关闭后焦点归还——键盘用户会「消失」到背景内容里，读屏也会把背景当成可交互区
 * （违反 WCAG 2.4.3 焦点顺序 / 2.1.2 无键盘陷阱）。
 *
 * 用法：给弹层根元素挂 ref，然后 `useFocusTrap(open, ref)`。
 *
 * opts.focusPanel（2026-12-18 HIG 模态审查）：初始聚焦落在**面板本身**
 * （根元素需 tabIndex={-1}）而不是第一个可聚焦控件——读屏先播报
 * dialog 的 aria-label/labelledby 标题，再由用户 Tab 进去。刮刮乐中奖层 /
 * 十连结果层 / 抽卡弹窗 / 宠物起名层此前各自手写了「聚焦面板 + Esc +
 * 焦点归还」，唯独没有 Tab 圈定：Tab 到最后一个按钮后会穿到遮罩背后的
 * 页面（WCAG 2.1.2 无键盘陷阱）。这四个改为挂本 hook 并开 focusPanel，
 * 行为与原先一致、只多出循环。
 */
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "details > summary",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** 保存成功后列表常会先关弹窗、再等 GET 回来才解除触发按钮 disabled。
 *  浏览器对 disabled 按钮的 focus() 无效，所以关闭时若 prev 暂不可用，
 *  在有限窗口内按帧重试，等它恢复可聚焦再归还；不能无限轮询。 */
const FOCUS_RESTORE_TIMEOUT_MS = 5000;
const FOCUS_RESTORE_RETRY_MS = 32;

// 例如聊天室抽屉 → 清空确认框。二者都在 document 捕获 Tab，
// 只有最后打开的一层可以接管键盘，否则外层会把焦点从确认框抢走。
const activeTraps: symbol[] = [];

export function useFocusTrap(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
  opts?: { focusPanel?: boolean },
) {
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearRestoreTimer = useCallback(() => {
    if (restoreTimer.current !== null) clearTimeout(restoreTimer.current);
    restoreTimer.current = null;
  }, []);

  useEffect(() => {
    if (!open) return;
    clearRestoreTimer();
    const root = ref.current;
    if (!root) return;
    const trap = Symbol();
    activeTraps.push(trap);
    // 记录打开前的焦点，关闭时归还（避免焦点掉回 body 顶部）
    const prev = document.activeElement as HTMLElement | null;
    const items = () =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      );
    // 初始聚焦：focusPanel 模式落面板本身；否则优先 data-autofocus
    // （如输入框），否则第一个可聚焦元素
    const first = opts?.focusPanel
      ? root
      : (root.querySelector<HTMLElement>("[data-autofocus]") ??
        items()[0] ?? root);
    first?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || activeTraps.at(-1) !== trap) return;
      const list = items();
      if (list.length === 0) {
        e.preventDefault();
        return;
      }
      const head = list[0];
      const tail = list[list.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const outside = !active || !root.contains(active);
      if (e.shiftKey && (active === head || outside)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && (active === tail || outside)) {
        e.preventDefault();
        head.focus();
      }
    };
    // 捕获阶段监听：先于页面其它 keydown 处理，避免被 stopPropagation 吞掉
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      activeTraps.splice(activeTraps.indexOf(trap), 1);
      if (!prev?.isConnected) return;
      const startedAt = Date.now();
      const tryRestore = () => {
        restoreTimer.current = null;
        if (!prev.isConnected) return;
        const active = document.activeElement;
        const focusStillFree =
          !active ||
          active === document.body ||
          active === document.documentElement ||
          active === prev;
        // 用户在等异步刷新期间已主动把焦点移到别的控件时不再抢回来。
        if (!focusStillFree) return;
        const disabled =
          "disabled" in prev &&
          Boolean((prev as HTMLButtonElement).disabled);
        if (!disabled) {
          prev.focus?.();
          if (document.activeElement === prev) return;
        }
        if (Date.now() - startedAt >= FOCUS_RESTORE_TIMEOUT_MS) return;
        restoreTimer.current = setTimeout(
          tryRestore,
          FOCUS_RESTORE_RETRY_MS,
        );
      };
      tryRestore();
    };
  }, [open, ref, opts?.focusPanel, clearRestoreTimer]);

  // 组件彻底卸载时取消尚未成功的焦点归还重试，避免残留 timer。
  useEffect(() => clearRestoreTimer, [clearRestoreTimer]);
}
