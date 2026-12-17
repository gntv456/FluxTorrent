"use client";

import { createPortal } from "react-dom";

/**
 * 种子行操作列的按钮组（从 torrent-actions.tsx 拆出，300 行门禁）。
 * 纯展示：全部动作由父组件以回调传入，本组件不持有任何业务状态。
 *
 * 行尾四键：⬇ 下载 · ☆ 收藏 · 🔗 复制直链 · ⋮ 更多（编辑/删除）。
 * 收藏与复制直链此前只在 ⋮ 菜单里（两次点击），现在提为直接入口——
 * 同类站口径的行尾三键；菜单保留，编辑/删除仍在里面。
 */
export function TorrentActionButtons({
  busy,
  dlLabel,
  bookmarkLabel,
  copyLabel,
  moreLabel,
  open,
  menuPos,
  menuRef,
  moreBtnRef,
  onDownload,
  onBookmark,
  onCopy,
  onToggleMenu,
  children,
}: {
  busy: boolean;
  dlLabel: string;
  bookmarkLabel: string;
  copyLabel: string;
  moreLabel: string;
  open: boolean;
  menuPos: { top: number; right: number } | null;
  menuRef: React.Ref<HTMLSpanElement>;
  moreBtnRef: React.Ref<HTMLButtonElement>;
  onDownload: () => void;
  onBookmark: () => void;
  onCopy: () => void;
  onToggleMenu: () => void;
  /** ⋮ 菜单的内容（portal 到 body；父组件持有 role=menu 的项） */
  children?: React.ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onDownload}
        disabled={busy}
        className="torrents-action"
        title={dlLabel}
        aria-label={dlLabel}
      >
        ⬇
      </button>
      <button
        type="button"
        onClick={onBookmark}
        disabled={busy}
        className="torrents-action torrents-action--quiet"
        title={bookmarkLabel}
        aria-label={bookmarkLabel}
      >
        ☆
      </button>
      <button
        type="button"
        onClick={onCopy}
        disabled={busy}
        className="torrents-action torrents-action--quiet"
        title={copyLabel}
        aria-label={copyLabel}
      >
        🔗
      </button>
      <button
        type="button"
        className="torrents-action"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={moreLabel}
        title={moreLabel}
        ref={moreBtnRef}
        onClick={onToggleMenu}
      >
        ⋮
      </button>
      {open &&
        menuPos &&
        createPortal(
          <span
            className="torrents-menu torrents-menu--fixed"
            role="menu"
            ref={menuRef}
            style={{ top: menuPos.top, right: menuPos.right }}
          >
            {children}
          </span>,
          document.body,
        )}
    </>
  );
}
