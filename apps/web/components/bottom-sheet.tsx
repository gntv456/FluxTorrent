"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useFocusTrap } from "@/lib/use-focus-trap";

/** Bottom Sheet 通用件（M3，移动端方案 §交互规范）：
 *  圆角 18 · grabber · max-height 82% · 遮罩 rgba(8,19,31,.42)。
 *  关闭：下拉 grabber 区 ≥64px / 关闭按钮 / 点遮罩 / ESC。打开锁 body 滚动。
 *  仅 <md 渲染由调用方控制（外层 md:hidden），本组件不判断点。 */
export function BottomSheet({
  open,
  onClose,
  title,
  closeLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  children: ReactNode;
}) {
  const [dragY, setDragY] = useState(0);
  const startY = useRef<number | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // 挂到 body：未 portal 的 fixed 会被中间层的 transform/filter/backdrop
  // 限制在局部盒内（见 modal.tsx 注释），层级也受路由容器约束。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // 焦点圈定：Tab 不穿透到遮罩后的页面（ZT81）
  useFocusTrap(open && mounted, sheetRef);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || !mounted) return null;

  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    startY.current = e.clientY;
  };
  const onMove = (e: React.PointerEvent) => {
    if (startY.current === null) return;
    setDragY(Math.max(0, e.clientY - startY.current));
  };
  const resetDrag = () => {
    setDragY(0);
    startY.current = null;
  };
  const onUp = () => {
    if (dragY >= 64) onClose();
    resetDrag();
  };

  return createPortal(
    <div
      className="bsheet-root"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={e => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        // React portal 的确认框也会冒泡至此，但 Esc 应只关闭最上层。
        if (!e.currentTarget.contains(e.target as Node)) return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="bsheet-mask" onClick={onClose} />
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="bsheet"
        style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        {closeLabel && (
          <button
            type="button"
            className="bsheet__close"
            aria-label={closeLabel}
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
        <div
          className="bsheet__grab"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={resetDrag}
        >
          <span className="bsheet__bar" aria-hidden />
          <p className="bsheet__title">{title}</p>
        </div>
        <div className="bsheet__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
