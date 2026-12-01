"use client";

import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { useIsCompact } from "@/lib/hooks/use-media";
import { EmptyState } from "@/components/ui/empty-state";

/** 领取记录表（绩效完善批拆件，守 _inner 行数门）。
 *  从 _inner.tsx 按域外移：desktop 表格 + compact 行卡片双档，
 *  渲染逻辑原样搬移（compact 档表格挂 sr-only，卡片可见）。 */
export function JixiaoClaimTable({
  claims,
  emptyLabel,
}: {
  claims: {
    id: number;
    type_name: string;
    period: string;
    amount: number;
    source?: string | null;
    claimed_at: string;
  }[];
  emptyLabel: string;
}) {
  const { dict, locale } = useI18n();
  const t = dict.jixiao2;
  const compact = useIsCompact();
  return (
    <>
      {compact && claims.length > 0 && (
        <div className="trow-list p-2">
          {claims.map((c) => (
            <div className="claimcard" key={c.id}>
              <p className="claimcard__hd">
                <span className="claimcard__name">{c.type_name}</span>
                <span className="num font-bold">
                  +{c.amount.toLocaleString()}
                </span>
              </p>
              <p className="claimcard__meta num">
                <span>{c.period}</span>
                <span>
                  {c.source === "worker" ? t.paidByWorker : t.paidBySelf}
                </span>
                <span>
                  {new Date(c.claimed_at).toLocaleString(dateLocale(locale))}
                </span>
              </p>
            </div>
          ))}
        </div>
      )}
      {(!compact || claims.length === 0) && (
        <table
          className={
            compact && claims.length > 0
              ? "nexus-table sr-only"
              : "nexus-table"
          }
        >
          <tbody>
            {compact && (
              <tr>
                <td colSpan={5} className="py-2">
                  <EmptyState title={emptyLabel} compact />
                </td>
              </tr>
            )}
            {!compact && (
              <thead>
                <tr>
                  <th scope="col" className="colhead">{t.colName}</th>
                  <th scope="col" className="colhead">{t.colPeriod}</th>
                  <th scope="col" className="colhead">{t.colAmount}</th>
                  <th scope="col" className="colhead">{t.colPaidBy}</th>
                  <th scope="col" className="colhead">{t.colAt}</th>
                </tr>
              </thead>
            )}
            {!compact && (
              <>
                {claims.map((c) => (
                  <tr key={c.id}>
                    <td>{c.type_name}</td>
                    <td className="num">{c.period}</td>
                    <td className="num font-bold">
                      +{c.amount.toLocaleString()}
                    </td>
                    <td className="text-xs">
                      {c.source === "worker" ? t.paidByWorker : t.paidBySelf}
                    </td>
                    <td className="text-xs text-sub">
                      {new Date(c.claimed_at).toLocaleString(
                        dateLocale(locale),
                      )}
                    </td>
                  </tr>
                ))}
                {claims.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-2">
                      <EmptyState title={emptyLabel} compact />
                    </td>
                  </tr>
                )}
              </>
            )}
          </tbody>
        </table>
      )}
    </>
  );
}
