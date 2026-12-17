"use client";

import { createPortal } from "react-dom";

/**
 * 种子行操作列的按钮组（从 torrent-actions.tsx 拆出，300 行门禁）。
 * 纯展示：全部动作由父组件以回调传入，本组件不持有任何业务状态。
 *
 * 行尾三键：⬇ 下载 · 🔗 复制直链 · ⋮ 更多（收藏/编辑/删除）。
 *
 * ⚠ 收藏**不能**提为行尾常驻键（2026-12-17 审查撤销）：列表行拿不到
 * 「是否已收藏」的初始态（该标志只在 /torrents/{id}/aggregate 里，列表行
 * 没有它），做成常驻键就是一枚不会变亮的假开关——用户点了只看到「已收藏」
 * toast、图标永远不变。收藏留在 ⋮ 菜单里，与原行为一致。
 */
export function TorrentActionButtons({
  busy,
  dlLabel,
  copyLabel,
  moreLabel,
  open,
  menuPos,
  menuRef,
  moreBtnRef,
  onDownload,
  onCopy,
  onToggleMenu,
  children,
}: {
  busy: boolean;
  dlLabel: string;
  copyLabel: string;
  moreLabel: string;
  open: boolean;
  menuPos: { top: number; right: number } | null;
  menuRef: React.Ref<HTMLSpanElement>;
  moreBtnRef: React.Ref<HTMLButtonElement>;
  onDownload: () => void;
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
