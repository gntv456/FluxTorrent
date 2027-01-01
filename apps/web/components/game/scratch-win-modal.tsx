"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useFocusTrap } from "@/lib/use-focus-trap";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";

/**
 * 刮刮乐独立中奖浮层（样图落地）：单张结算后弹出，展示图标 / 标题 /
 * 描述 / 净收金额，提供「再刮一张」与「十连」入口。纯呈现哑件，文案与
 * 金额由页面按后端结果拼好传入；自动连刮进行中页面不会打开本浮层。
 * Esc 关闭 / 遮罩点击关闭的范式与 SwTenModal 一致；初始聚焦面板、Tab
 * 圈定、关闭后焦点归还走 useFocusTrap（focusPanel）。
 */

export type ScratchWinKind = "win" | "lose" | "tie" | "jackpot";

const KIND_ICON: Record<ScratchWinKind, string> = {
  jackpot: "💎",
  win: "✨",
  tie: "🎫",
  lose: "🍀",
};

export function ScratchWinModal({
  open,
  kind,
  title,
  desc,
  amount,
  amountSuffix,
  againLabel,
  tenLabel,
  closeLabel,
  onAgain,
  onTen,
  onClose,
}: {
  open: boolean;
  kind: ScratchWinKind;
  title: string;
  desc: string;
  amount: string;
  amountSuffix?: string;
  againLabel: string;
  tenLabel?: string;
  closeLabel: string;
  onAgain: () => void;
  onTen?: () => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  // 挂到 body：未 portal 的 fixed 会被中间层的 transform/filter/backdrop
  // 限制在局部盒内（见 modal.tsx 注释），层级也受路由容器约束。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useFocusTrap(open && mounted, panelRef, { focusPanel: true });
  useBodyScrollLock(open && mounted);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="sw-win-overlay" role="presentation" onClick={onClose}>
      <div
        ref={panelRef}
        className={`sw-win-dialog ${kind}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="sw-win-x"
          onClick={onClose}
          aria-label={closeLabel}
        >
          ✕
        </button>
        <div className="sw-win-ic" aria-hidden>
          {KIND_ICON[kind]}
        </div>
        <div className={`sw-win-title ${kind}`}>{title}</div>
        {desc && <div className="sw-win-desc">{desc}</div>}
        <div className="sw-win-amt num">
          {amount}
          {amountSuffix && <small>{amountSuffix}</small>}
        </div>
        <div className="sw-win-btns">
          <button type="button" className="sw-cta arc-chip" onClick={onAgain}>
            {againLabel}
          </button>
          {tenLabel && onTen && (
            <button
              type="button"
              className="sw-cta cta-primary"
              onClick={onTen}
            >
              {tenLabel}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
