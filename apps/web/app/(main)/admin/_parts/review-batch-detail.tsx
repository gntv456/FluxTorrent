"use client";

/** 批量审核确认框内的种子摘要清单（admin/page.tsx 的 batchDecide 用）。
 *  每行「看详情」→ 打开种子审核详情弹窗（ReviewDetailDialog）。 */
import type { PendingTorrent } from "./admin-shared";

export function BatchReviewDetail({
  items,
  onOpen,
  label,
}: {
  items: PendingTorrent[];
  onOpen: (id: number) => void;
  label: string;
}) {
  return (
    <ul className="max-h-60 overflow-y-auto text-xs">
      {items.map((x) => (
        <li key={x.id} className="flex items-start gap-2 py-1">
          <span className="min-w-0 flex-1">
            <b>{x.name}</b>
            <span className="text-sub">
              {" "}
              · {(x.size / 1024 / 1024).toFixed(2)}GB ·{" "}
              {x.owner_name ?? "—"}
            </span>
            {x.small_descr ? (
              <span className="block text-sub">{x.small_descr}</span>
            ) : null}
          </span>
          <button
            type="button"
            className="ui-btn ui-btn--secondary ui-btn--sm shrink-0"
            onClick={() => onOpen(x.id)}
          >
            {label}
          </button>
        </li>
      ))}
    </ul>
  );
}
