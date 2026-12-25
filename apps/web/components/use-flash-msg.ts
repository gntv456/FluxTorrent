"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** 列表 flash：新消息取消旧定时器，卸载时清理，防旧定时器清掉新消息。 */
export function useFlashMsg(ms = 3000) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const flash = useCallback(
    (m: string) => {
      setMsg(m);
      stop();
      timer.current = setTimeout(() => setMsg(null), ms);
    },
    [stop, ms],
  );
  const reset = useCallback(() => {
    stop();
    setMsg(null);
  }, [stop]);
  useEffect(() => stop, [stop]);
  return { msg, flash, reset };
}
