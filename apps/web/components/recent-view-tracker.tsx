"use client";

import { useEffect } from "react";
import { pushRecentView } from "@/lib/recent-views";

/** 最近浏览采集器：挂种子详情页，只写本地、零请求、零 DOM。 */
export function RecentViewTracker({
  userId,
  torrentId,
  name,
}: {
  userId: number | undefined;
  torrentId: number;
  name: string;
}) {
  useEffect(() => {
    pushRecentView(userId, torrentId, name);
  }, [userId, torrentId, name]);
  return null;
}
