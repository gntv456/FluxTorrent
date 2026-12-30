"use client";

import { useRef, useState } from "react";

/** 2 × 64px。只有拖动中的位置是临时值，点击、成功关闭、Esc 共享 open。 */
export function useSwipe(open: boolean, setOpen: (v: boolean) => void) {
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<number | null>(null);
  const moved = useRef(false);
  const dx = useRef(0);
  const rest = open ? -128 : 0;
  const bind = {
    onPointerDown(e: React.PointerEvent) {
      moved.current = false;
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      start.current = e.clientX;
      dx.current = 0;
    },
    onPointerMove(e: React.PointerEvent) {
      if (start.current === null || !e.isPrimary) return;
      dx.current = e.clientX - start.current;
      if (Math.abs(dx.current) < 8 && !moved.current) return;
      moved.current = true;
      setDrag(Math.max(-128, Math.min(0, rest + dx.current)));
    },
    onPointerUp() {
      if (start.current === null) return;
      start.current = null;
      if (moved.current) setOpen(rest + dx.current < -64);
      setDrag(null);
    },
    onPointerCancel() {
      start.current = null;
      setDrag(null);
    },
    onClickCapture(e: React.MouseEvent) {
      if (moved.current && e.detail !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
      moved.current = false;
    },
  };
  return [drag ?? rest, bind] as const;
}
