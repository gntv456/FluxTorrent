"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { useI18n } from "@/i18n/client";

/** 已选条件独立于弹层，手机和桌面共用一份表单和一组可移除的条件。 */
export function MobileSearch({ children, conditions }: {
  children: ReactNode;
  conditions: ReactNode;
}) {
  const { dict } = useI18n();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setOpen(false);
    };
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => { if (wide.matches) setOpen(false); };
    wide.addEventListener("change", onWide);
    document.addEventListener("keydown", onKey);
    return () => {
      wide.removeEventListener("change", onWide);
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        type="button" className="tsb-launch md:hidden"
        aria-haspopup="dialog" aria-expanded={open}
        aria-controls="torrent-search-sheet" onClick={() => setOpen(true)}
      >
        <Icon name="search" size={18} />
        {dict.torrents2.searchTitle}
      </button>
      {conditions}
      <div id="torrent-search-sheet"
        ref={panelRef}
        className={`tsb-sheet${open ? " is-open" : ""}`}
        role={open ? "dialog" : undefined}
        aria-modal={open || undefined}
        aria-label={open ? dict.torrents2.searchTitle : undefined}
      >
        <div className="tsb-sheet__hd md:hidden">
          <p className="tsb-sheet__title">{dict.torrents2.searchTitle}</p>
          <button
            type="button"
            className="tsb-sheet__close"
            aria-label={dict.common.cancel}
            onClick={() => setOpen(false)}
          >
            ×
          </button>
        </div>
        <div className="tsb-sheet__body">{children}</div>
      </div>
      {open && (
        <div
          className="tsb-sheet__mask"
          aria-hidden="true"
          onClick={() => setOpen(false)}
        />
      )}
    </>
  );
}
