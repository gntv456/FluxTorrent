"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";

// Only carry a same-tab list click to its destination. Never put search terms
// in a shared detail URL, or accept a redirect destination from query params.
let pending: { path: string; search: string } | undefined;

// SPA links can navigate before the listing's effects have mounted. Prefer
// the actual predecessor, also available after a detail-page reload.
function previousList() {
  const { navigation } = window as Window & {
    navigation?: {
      currentEntry: { index: number } | null;
      entries: () => { url: string | null }[];
    };
  };
  const index = navigation?.currentEntry?.index ?? 0;
  const url = index > 0 ? navigation?.entries()[index - 1]?.url : null;
  if (!url) return;
  const from = new URL(url);
  if (from.origin === location.origin && from.pathname === "/torrents") {
    return from.search;
  }
}

export function useLibraryOrigin() {
  useEffect(() => {
    function remember(e: MouseEvent) {
      if (!(e.target instanceof Element) || e.button !== 0 ||
        e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest("a");
      pending = undefined;
      if (a && a.target !== "_blank" && a.origin === location.origin &&
        /^\/torrent\/\d+$/.test(a.pathname) &&
        location.pathname === "/torrents" && location.search) {
        pending = { path: a.pathname, search: location.search };
      }
    }
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, []);
}

export function LibraryReturn() {
  const { dict } = useI18n();
  const [search, setSearch] = useState("");
  useEffect(() => {
    const from = pending;
    pending = undefined;
    const previous = previousList();
    if (previous !== undefined) {
      setSearch(previous);
    } else if (from?.path === location.pathname) {
      setSearch(from.search);
    } else if (document.referrer) {
      // A plain anchor (including the tablet preview) reloads the document.
      const ref = new URL(document.referrer);
      const nav = performance.getEntriesByType("navigation")[0];
      if (ref.origin === location.origin && ref.pathname === "/torrents" &&
          nav && new URL(nav.name).pathname === location.pathname) {
        setSearch(ref.search);
      }
    }
  }, []);
  return (
    <a href={`/torrents${search}`}>
      {search ? `← ${dict.tdetail.backToResults}` : dict.nav.library}
    </a>
  );
}
