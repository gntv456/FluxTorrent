"use client";

import { useEffect, useState } from "react";
import { api, hasSessionCookie } from "@/lib/api-client";
import { MAIL_UNREAD_EVENT } from "@/lib/mail-event";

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
          const { count } = JSON.parse((ev as MessageEvent).data);
          if (Number.isSafeInteger(count) && count >= 0) {
            version++;
            setLive(count);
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
