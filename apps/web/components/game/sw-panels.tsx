"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useFocusTrap } from "@/lib/use-focus-trap";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { useI18n } from "@/i18n/client";

/**
 * 甜梦奇境·样图组件三件：stat-row（三格数据宝石）/ 历史行列表 /
 * cta-row（单抽 + 十连）。供九宫格 / 刮刮乐 / 大转盘等专注页复用，
 * 文案由页面用 i18n 合成后传入，组件保持哑件。
 */

export function SwStatRow({
  items,
}: {
  items: { lb: string; vl: string; tone?: "gold" | "green" }[];
}) {
  return (
    <div className="sw-stat-row">
      {items.map((it) => (
        <div key={it.lb} className="sw-stat">
          <div className="sw-stat-lb">{it.lb}</div>
          <div className={`sw-stat-vl num${it.tone ? ` ${it.tone}` : ""}`}>
            {it.vl}
          </div>
        </div>
      ))}
    </div>
  );
}

export interface SwHistRow {
  t: string;
  txt: string;
  net: number;
}

export function SwHist({ rows, empty }: { rows: SwHistRow[]; empty: string }) {
  if (rows.length === 0) {
    return <p className="sw-hist-empty">{empty}</p>;
  }
  return (
    <div className="sw-hist">
      {rows.map((r, i) => (
        <div key={i} className="sw-hrow">
          <span className="sw-htime num">{r.t}</span>
          <span className="sw-htxt">{r.txt}</span>
          <span className={`sw-hamt num${r.net >= 0 ? " win" : " lose"}`}>
            {r.net >= 0 ? `+${r.net}` : r.net}
          </span>
        </div>
      ))}
    </div>
  );
}

export function SwCtaRow({
  primaryLabel,
  goldLabel,
  onPrimary,
  onGold,
  primaryDisabled,
  goldDisabled,
  goldBusy,
  primaryGold,
  autoLabel,
  autoActive,
  autoDisabled,
  onAuto,
}: {
  primaryLabel: string;
  /** 不传则只渲染主按钮（如转盘的中心 GO 已是主行动） */
  goldLabel?: string;
  onPrimary: () => void;
  onGold?: () => void;
  primaryDisabled?: boolean;
  goldDisabled?: boolean;
  goldBusy?: boolean;
  /** 主钮走香槟金（样图的大金开始键，转盘用） */
  primaryGold?: boolean;
  /** 一直抽/一直刮：传入 onAuto 才渲染第三键 */
  autoLabel?: string;
  autoActive?: boolean;
  autoDisabled?: boolean;
  onAuto?: () => void;
}) {
  return (
    <div className="sw-cta-row">
      <button
        type="button"
        className={`sw-cta ${primaryGold ? "cta-gold" : "cta-primary"}`}
        onClick={onPrimary}
        disabled={primaryDisabled}
      >
        {primaryLabel}
      </button>
      {goldLabel && (
        <button
          type="button"
          className="sw-cta cta-gold"
          onClick={onGold}
          disabled={goldDisabled}
        >
          {goldBusy ? "…" : goldLabel}
        </button>
      )}
      {onAuto && (
        <button
          type="button"
          className={`sw-cta cta-auto${autoActive ? " on" : ""}`}
          onClick={onAuto}
          disabled={autoDisabled}
        >
          <span aria-hidden>{autoActive ? "⏸" : "▶"}</span> {autoLabel}
        </button>
      )}
    </div>
  );
}

/** 十连结果浮层：十张结果 + 合计净收 */
export function SwTenModal({
  open,
  title,
  rows,
  totalLabel,
  onClose,
  closeLabel,
  note,
  totalNet,
}: {
  open: boolean;
  title: string;
  rows: { label: string; net: number }[];
  totalLabel: string;
  onClose: () => void;
  closeLabel?: string;
  /** 连抽封顶/部分结果说明（可多段用 · 拼好传入） */
  note?: string;
  /** 列表只展示前 N 笔时，合计要按全部结果传，不能拿可见行求和 */
  totalNet?: number;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { dict } = useI18n();
  // 挂到 body：未 portal 的 fixed 会被中间层的 transform/filter/backdrop
  // 限制在局部盒内（见 modal.tsx 注释），层级也受路由容器约束。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // 初始聚焦面板 / Tab 圈定 / 关闭后焦点归还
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
  const total = totalNet ?? rows.reduce((s, r) => s + r.net, 0);
  const titleId = "sw-ten-title";
  return createPortal(
    <div
      className="sw-ten-overlay"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        className="sw-ten"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sw-ten-hd">
          <h4 id={titleId}>{title}</h4>
          <button
            type="button"
            className="sw-ten-x"
            onClick={onClose}
            aria-label={closeLabel ?? dict.review.ariaClose}
          >
            ✕
          </button>
        </div>
        <div className="sw-ten-list">
          {rows.map((r, i) => (
            <div key={i} className={`sw-ten-row${r.net > 0 ? " win" : ""}`}>
              <span>{r.label}</span>
              <span className="num">{r.net >= 0 ? `+${r.net}` : r.net}</span>
            </div>
          ))}
        </div>
        <div className="sw-ten-total num">
          {totalLabel.replace("{net}", String(total))}
        </div>
        {note && <p className="sw-ten-note">{note}</p>}
      </div>
    </div>,
    document.body,
  );
}
