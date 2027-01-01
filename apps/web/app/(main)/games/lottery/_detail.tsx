"use client";

/** 固定抽签·详情弹窗内容（拆件守 300 行门禁）。
 *  只做展示，读/写状态由外层 _inner 传入。 */

import type { ReactNode } from "react";
import { fmt, fmtCur } from "@/i18n/config";
import { BTN_MD_SKY } from "@/lib/ui-classes";
import type { Detail, Prize } from "./detail";
import { statusKey } from "./detail";

export function LotteryDetail({
  detail,
  t,
  currency,
  busy,
  onJoin,
  children,
}: {
  detail: Detail;
  t: Record<string, string>;
  currency: string;
  busy: boolean;
  onJoin: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="wrap-anywhere">
      {detail.intro && (
        <p className="mt-1 text-sm opacity-70">{detail.intro}</p>
      )}
      <div className="mt-2 text-sm">
        {fmt(t.participants, { n: detail.participants })}
        {detail.ticketPrice > 0 &&
          ` · ${fmtCur(t.ticketPrice, { n: detail.ticketPrice }, currency)}`}
      </div>
      <div className="mt-1 text-xs opacity-70">
        {detail.trigger === "scheduled" && detail.drawAt
          ? fmt(t.drawAt, { t: detail.drawAt.slice(0, 16).replace("T", " ") })
          : detail.threshold
            ? fmt(t.threshold, { n: detail.threshold })
            : ""}
        {detail.fallbackAt &&
          ` · ${fmt(t.fallback, {
            t: detail.fallbackAt.slice(0, 16).replace("T", " "),
          })}`}
      </div>

      <h3 className="mt-3 text-sm font-bold">{t.prizes}</h3>
      <ul className="mt-1 text-sm">
        {detail.prizes.map((p) => (
          <PrizeRow key={p.id} prize={p} qty={t.prizeQty} />
        ))}
      </ul>

      {detail.status === "open" && (
        <button
          className={BTN_MD_SKY + " mt-3 w-full"}
          disabled={busy || detail.joined}
          onClick={() => onJoin()}
        >
          {detail.joined
            ? t.joined
            : detail.ticketPrice > 0
              ? fmtCur(t.ticketPrice, { n: detail.ticketPrice }, currency)
              : t.joinFree}
        </button>
      )}

      {detail.winners.length > 0 && (
        <>
          <h3 className="mt-3 text-sm font-bold">{t.winners}</h3>
          <ul className="mt-1 text-sm">
            {detail.winners.map((w, i) => (
              <li key={i} className="flex justify-between py-0.5">
                <span>
                  {w.username} · {w.prizeName}
                </span>
                <span className="opacity-60">
                  {t[statusKey(w.status)]}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {children}
    </div>
  );
}

function PrizeRow({
  prize,
  qty,
}: {
  prize: Prize;
  qty: string;
}) {
  return (
    <li className="flex justify-between py-0.5">
      <span>{prize.name}</span>
      <span className="opacity-60">{fmt(qty, { n: prize.quantity })}</span>
    </li>
  );
}
