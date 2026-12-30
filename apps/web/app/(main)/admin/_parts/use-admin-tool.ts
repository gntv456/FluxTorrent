"use client";

import { useCallback, useEffect, useState } from "react";
import type { PanelEntry } from "@/components/admin-shell";
import { LEGACY_TOOL } from "./legacy-tool";

function current() {
  const raw = new URLSearchParams(window.location.search).get("tool");
  if (!raw) return "overview";
  return Object.hasOwn(LEGACY_TOOL, raw) ? LEGACY_TOOL[raw]! : raw;
}

export function useAdminTool(entries: PanelEntry[]) {
  const [tool, setTool] = useState("");
  useEffect(() => {
    const read = () => setTool(current());
    read();
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    const e = entries.find(x => x.tab_key === tool);
    if (e && !e.url.startsWith("/admin?tool=")) {
      window.location.replace(e.url);
    }
  }, [entries, tool]);
  const handleTool = useCallback((key: string) => {
    const e = entries.find(x => x.tab_key === key);
    if (e && !e.url.startsWith("/admin?tool=")) {
      window.location.assign(e.url);
      return;
    }
    if (key !== current()) {
      const url = `/admin?tool=${encodeURIComponent(key)}`;
      window.history.pushState(null, "", url);
      setTool(key);
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() => {
      const h = document.querySelector<HTMLElement>(".pghd h1");
      if (h) {
        h.tabIndex = -1;
        h.focus({ preventScroll: true });
      }
    });
  }, [entries]);
  return { tool, handleTool };
}
