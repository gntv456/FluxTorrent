"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import type { PanelEntry } from "./admin-shell";

export const AdminAccess = createContext<readonly string[]>([]);
export function useAdminPermission(key: string) {
  return useContext(AdminAccess).includes(key);
}

interface Directory {
  permissions?: string[];
  entries: PanelEntry[];
  role: string;
  class_id?: number;
  specialist?: boolean;
}

// 部分旧登记项没有 perm_key。只对照对应 GET 的权限再收窄，绝不补回
// 服务端已过滤的工具（包括被站长移除、停用或个人撤权的入口）。
const required: Record<string, string> = {
  reviews: "torrent.review", autoreview: "torrent.review",
  appeals: "appeal.handle", audit: "audit.view",
  stats: "stats.view", seedstats: "seed.stats.view", ops: "settings.manage",
  homelayout: "layout.manage", viewlayout: "layout.manage",
  ads: "ads.manage", hr: "hr.view", hrpardon: "hr.pardon",
  agents: "agents.view", uploaders: "uploaders.view",
  testip: "testip", ipcheck: "ip.check", clearcache: "clearcache",
};
const empty: PanelEntry[] = [];
export function useAdminDirectory() {
  const { dict } = useI18n();
  const [panel, setPanel] = useState<Directory>();
  const [error, setError] = useState<"denied" | "network">();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setError(undefined);
    setPanel(undefined);
    api.get<{ perms: string[] }>("/api/v1/me/perms").then(async ({ perms }) => {
      if (!live) return;
      // Independent capabilities do not grant access to staffpanel or to
      // overview. Never request a restricted directory to discover them.
      if (!perms.includes("staff.panel")) {
        const entries: PanelEntry[] = [];
        if (perms.includes("forums.manage")) entries.push({
          tab_key: "forums", section: "content", min_class: 0,
          name: dict.adminNav.forums.label, info: dict.adminNav.forums.tip,
          url: "/admin/forums",
        });
        if (perms.includes("seed.stats.view")) entries.push({
          tab_key: "seedstats", section: "system", min_class: 0,
          name: dict.adminNav.seedstats.label,
          info: dict.adminNav.seedstats.tip,
          url: "/admin?tool=seedstats",
        });
        if (entries.length) setPanel({
          entries, role: "", specialist: true, permissions: perms,
        });
        else setError("denied");
        return;
      }
      const data = await api.get<Directory>("/api/v1/admin/staffpanel");
      if (!live) return;
      const entries = data.entries.filter(({ tab_key: k }) =>
        !Object.hasOwn(required, k) || perms.includes(required[k]!),
      );
      if (perms.includes("staff.message")) {
        for (const k of ["inbox", "alerts"] as const) {
          const tab_key = "staff-" + k;
          if (!entries.some(e => e.tab_key === tab_key)) entries.push({
            section: "dashboard", tab_key, name: dict.mail[k],
            info: k === "inbox" ? dict.admin.inboxHint : dict.mail.alerts,
            url: `/mail?v=${k}`, min_class: 90,
          });
        }
      }
      setPanel({ ...data, entries, permissions: perms });
    }).catch(e => {
      if (live) setError(e instanceof ApiError && e.code === 2003
        ? "denied" : "network");
    });
    return () => { live = false; };
  }, [dict, attempt]);
  const entries = panel?.entries ?? empty;
  return {
    permissions: panel?.permissions ?? [],
    entries, role: panel?.role ?? "", classId: panel?.class_id,
    error, ready: !!panel, specialist: panel?.specialist,
    retry: () => retry(n => n + 1),
    can: (key: string) => entries.some(e => e.tab_key === key),
  };
}
