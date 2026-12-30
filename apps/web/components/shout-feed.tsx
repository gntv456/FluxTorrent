"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import type { Shout } from "@/components/shout-row";

const REFRESH_SECS = 15;

/** 只有可见的聊天盒轮询；发送、撤回或清空后，旧快照不能覆盖新结果。 */
export function useShoutFeed(active: boolean) {
  const [items, setItems] = useState<Shout[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [countdown, setCountdown] = useState(REFRESH_SECS);
  const pending = useRef<symbol | null>(null);

  const load = useCallback(async () => {
    if (pending.current) return;
    const request = Symbol();
    pending.current = request;
    try {
      const rows = await api.get<Shout[]>("/api/v1/shoutbox");
      if (pending.current !== request) return;
      setItems(rows);
      setFailed(false);
    } catch {
      // 网络抖动时保留最近一次成功内容，明确显示失败，不能误导为管理员清空。
      if (pending.current === request) setFailed(true);
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setInterval>;
    function sync() {
      clearInterval(timer);
      pending.current = null;
      if (document.hidden) return;
      void load();
      let remaining = REFRESH_SECS;
      setCountdown(remaining);
      timer = setInterval(() => {
        if (--remaining === 0) {
          void load();
          remaining = REFRESH_SECS;
        }
        setCountdown(remaining);
      }, 1000);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer);
      pending.current = null;
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active, load]);

  function refreshAfterWrite(removed?: number | "all") {
    pending.current = null;
    if (removed === "all") {
      setItems([]);
      setFailed(false);
      return;
    }
    if (removed != null) {
      setItems((rows) => rows?.filter((row) => row.id !== removed) ?? null);
    }
    if (active && !document.hidden) void load();
  }

  return { items, failed, countdown, load, refreshAfterWrite };
}
