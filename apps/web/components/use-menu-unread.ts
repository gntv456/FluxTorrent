"use client";

import { useEffect, useState } from "react";
import { api, hasSessionCookie } from "@/lib/api-client";
import { MAIL_UNREAD_EVENT } from "@/lib/mail-event";
import { setStaffPending } from "./staff-pending-store";

export function useMenuUnread(
  initial: number | undefined,
  enabled = true,
): number {
  const [live, setLive] = useState<number>();

  useEffect(() => {
    if (!enabled || !hasSessionCookie()) return;
    let stream: EventSource | undefined;
    let version = 0;
    const close = () => {
      stream?.close();
      stream = undefined;
    };
    const connect = () => {
      if (typeof EventSource === "undefined") return;
      const es = new EventSource("/api/v1/me/messages/stream");
      stream = es;
      es.addEventListener("unread", (ev) => {
        if (stream !== es) return;
        try {
          const { count, staff } = JSON.parse((ev as MessageEvent).data);
          if (Number.isSafeInteger(count) && count >= 0) {
            version++;
            setLive(count);
          }
          // 同一帧顺带广播员工待办数：数字 = 员工（含 0 = 队列空），
          // null = 非员工（后端对无 staff.message 的会话推 null）。其它形态不动。
          if (staff === null) setStaffPending(null);
          else if (Number.isSafeInteger(staff) && staff >= 0) {
            setStaffPending(staff);
          }
        } catch {
          /* 忽略无效帧 */
        }
      });
      es.onerror = () => {
        if (stream === es && !hasSessionCookie()) close();
      };
    };

    // 写入已落库。立即读取真实计数；丢弃旧连接尚未送达的帧。
    const refresh = () => {
      const current = ++version;
      close();
      // 员工待办数只信 SSE 帧（后端单一口径），回读不自己加——refresh 里的
      // connect() 连上即推首帧，会把 staff 一并刷新。
      void api.get<{ unread: number }>("/api/v1/me/badges")
        .then(({ unread }) => {
          if (current === version && Number.isSafeInteger(unread)) {
            setLive(unread);
          }
        })
        .catch(() => {});
      connect();
    };

    connect();
    window.addEventListener(MAIL_UNREAD_EVENT, refresh);
    return () => {
      version++;
      close();
      window.removeEventListener(MAIL_UNREAD_EVENT, refresh);
    };
  }, [enabled]);

  return enabled ? live ?? initial ?? 0 : 0;
}
