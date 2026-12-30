"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import { Icon } from "@/components/icons";

const Bookmark = createContext<{
  active: boolean;
  busy: boolean;
  toggle: () => void;
} | null>(null);

/** 同一详情页只维护一份收藏状态，旋转设备或改变窗口宽度也不会丢失。 */
export function BookmarkProvider({
  id, initial, children,
}: { id: number; initial: boolean; children: ReactNode }) {
  const { dict } = useI18n();
  const [active, setActive] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (busy) return;
    const on = !active;
    setBusy(true);
    setActive(on);
    try {
      const ok = await toast.optimistic(
        on ? dict.torrent.bookmarkOk : dict.torrent.unbookmarkOk,
        {
          run: () => api.put(`/api/v1/torrents/${id}/bookmark`, { on }),
          rollbackMessage: dict.ui.optimisticRollback,
        },
      );
      if (!ok) setActive(!on);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Bookmark.Provider value={{ active, busy, toggle }}>
      {children}
    </Bookmark.Provider>
  );
}

export function TorrentBookmark({ mobile = false }: { mobile?: boolean }) {
  const state = useContext(Bookmark);
  const { dict } = useI18n();
  if (!state) return null;
  return (
    <button
      type="button"
      className={mobile ? "td-actionbar__btn" : "td-bookmark"}
      aria-pressed={state.active}
      aria-label={dict.torrents.bookmark}
      aria-busy={state.busy}
      aria-disabled={state.busy}
      onClick={state.toggle}
    >
      <Icon name="star" size={18}
        fill={state.active ? "currentColor" : "none"} />
      {!mobile && (state.active
        ? dict.torrent.bookmarkOk : dict.torrents.bookmark)}
    </button>
  );
}
