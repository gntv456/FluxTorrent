"use client";

import { useEffect, useState } from "react";
import { api, hasSessionCookie } from "@/lib/api-client";
import { AVATAR_EVENT } from "@/lib/avatar-event";

/** /me 返回口径（me handler） */
interface MeInfo {
  id: number;
  username: string;
  class_id?: number;
  class_name?: string | null;
  uploaded: number;
  downloaded: number;
  seeding: number;
  leeching: number;
  unread_messages?: number;
  avatar_url?: string | null;
  avatar_frame_css?: string | null;
  avatar_frame_image?: string | null;
  worn_medals?: { name: string; asset_ref?: string | null }[];
}

export function useUserMenuMe(setSpark: (value: number | null) => void) {
  const [me, setMe] = useState<MeInfo | null>(null);
  const [meFailed, setMeFailed] = useState(false);

  useEffect(() => {
    if (!hasSessionCookie()) return;
    let version = 0;
    let initialized = false;
    const reload = () => {
      const current = ++version;
      void api.get<MeInfo & { spark_balance?: number }>("/api/v1/me")
        .then((r) => {
          if (version !== current) return;
          if (initialized) {
            const { avatar_url, avatar_frame_css, avatar_frame_image } = r;
            setMe((m) => m
              ? { ...m, avatar_url, avatar_frame_css, avatar_frame_image }
              : r);
            return;
          }
          initialized = true;
          setMe(r);
          setSpark(r.spark_balance ?? null);
          void api.get<{ balance: number }>("/api/v1/me/spark")
            .then((b) => { if (version === current) setSpark(b.balance); })
            .catch(() => {});
        })
        .catch(() => {
          // A network failure does not invalidate the session.
          if (version === current && !initialized) setMeFailed(true);
        });
    };
    window.addEventListener(AVATAR_EVENT, reload);
    reload();
    return () => {
      version++;
      window.removeEventListener(AVATAR_EVENT, reload);
    };
  }, [setSpark]);
  return { me, meFailed };
}
