"use client";

import { RequestActions } from "@/components/request-actions";
import type { RequestRow } from "@/components/request-board";
import { useI18n } from "@/i18n/client";
import { timeAgo } from "@/lib/time-ago";

/** 样式常量（抽出来避免 JSX 内联 className 行超 80 列门禁） */
const CARD =
  "rounded-[var(--r-md)] border border-line " + "bg-[var(--surface-card)] p-3";
const ROW = "flex justify-between gap-2";

export type RequestCardRow = RequestRow;

/** 求种卡片视图（窄屏 < md 渲染）。
 *
 * ZT81（2026-10-02）：/requests 桌面端是 8 列 nowrap 表格（首列 min-width 260px），
 * 390px 屏必须左右拖拽才能看全一行，且列头与数据错位。这里复用站内既有的
 * 「表格 → 卡片」降级范式（见 torrent-row-card.tsx），窄屏改纵向卡片。
 */
export function RequestCardList({
  rows,
  onChanged,
}: {
  rows: RequestCardRow[];
  /** 应求成功后通知父级刷新列表 */
  onChanged: () => void;
}) {
  const { dict } = useI18n();
  const t = dict.requests;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.id} className={CARD}>
          <span className="block text-sm font-bold">{r.title}</span>
          {r.descr && (
            <p className="mt-1 line-clamp-2 text-xs text-sub">{r.descr}</p>
          )}
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <div className={ROW}>
              <dt className="text-sub">{t.colLatestBounty}</dt>
              <dd className="num font-bold">
                {r.latest_bounty?.toLocaleString() ?? "—"}
              </dd>
            </div>
            <div className={ROW}>
              <dt className="text-sub">{t.colBounty}</dt>
              <dd className="num">{r.bounty.toLocaleString()}</dd>
            </div>
            <div className={ROW}>
              <dt className="text-sub">{t.colComments}</dt>
              <dd className="num">{r.comments ?? "—"}</dd>
            </div>
            <div className={ROW}>
              <dt className="text-sub">{t.colBids}</dt>
              <dd className="num">{r.bids ?? "—"}</dd>
            </div>
          </dl>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="truncate text-xs text-sub">
              {r.username ?? "—"} · {timeAgo(r.created_at, dict.common)}
            </span>
            <RequestActions row={r} onChanged={onChanged} />
          </div>
        </li>
      ))}
    </ul>
  );
}
