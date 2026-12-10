/**
 * 保种区/拯救区共用标签切换（2026-11-29 站长口径：拯救区「我的复活任务」
 * 与列表做标签）。URL 驱动（?tab=xxx，首标签不带参数），RSC 链接式零 JS，
 * 样式与资源库视图切换药丸同源（GROUP/PILL 类串抄 torrents-view-switch）。
 */

import { withoutCursor, type TorrentsSP } from "./torrents-utils";
import { withParamOn } from "./library-page-shell";
// 药丸样式真源在 torrents-view-switch（palette 门禁：色类不得直写）
import {
  GROUP_CLS,
  PILL_CLS,
  ON_CLS,
  OFF_CLS,
} from "./torrents-view-switch";

export function LibraryTabs({
  basePath,
  sp,
  current,
  items,
  label,
}: {
  basePath: string;
  sp: TorrentsSP;
  /** 当前激活标签 key */
  current: string;
  /** 标签集：首项=默认视图（URL 不带 tab 参数） */
  items: { key: string; label: string }[];
  /** 药丸组 aria-label */
  label: string;
}) {
  const base = withoutCursor(sp);
  const href = (key: string) =>
    withParamOn(
      basePath,
      base,
      "tab",
      key === items[0].key ? undefined : key,
    );
  return (
    <div className={GROUP_CLS} role="group" aria-label={label}>
      {items.map((t) => {
        const on = t.key === current;
        return (
          <a
            key={t.key}
            href={href(t.key)}
            aria-current={on ? "page" : undefined}
            className={`libtab ${PILL_CLS} ${on ? ON_CLS : OFF_CLS}`}
          >
            {t.label}
          </a>
        );
      })}
    </div>
  );
}
