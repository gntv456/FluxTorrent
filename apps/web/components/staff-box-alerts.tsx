"use client";

import { useCallback, useEffect, useState } from "react";
import { pagedGet } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { ErrorPanel } from "@/components/ui/error-panel";
import type { StaffMsg } from "@/components/staff-box-desk";

/** 系统告警面板（2026-12-22 分栏）：permission 非空的自动告警
 *  （staff_alert 等）只读留档，不再占用户咨询的未答复列表。
 *  IA v2.2：子筛选由 URL 驱动（answered=0 待处理 / 1 已归档 / all 全部）；
 *  total（X-Total-Count）回传给页签数字——缺省「待处理」下它与
 *  /me/badges.staff.alerts 同口径。 */
export function StaffAlerts({
  answered,
  onTotal,
  onPick,
}: {
  answered: "0" | "1" | "all";
  /** 回传 total（X-Total-Count）；加载失败/非待处理筛选取 null */
  onTotal: (n: number | null) => void;
  /** 子筛选切换交回父级写 URL（URL 是唯一事实源） */
  onPick: (k: "0" | "1" | "all") => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.staffbox;
  const [rows, setRows] = useState<StaffMsg[] | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const load = useCallback(() => {
    setErr(null);
    const qs =
      answered === "0" ? "?alerts=1" : `?alerts=1&answered=${answered}`;
    pagedGet<StaffMsg>(`/api/v1/staffmessages${qs}`)
      .then((r) => {
        setRows(r.items);
        onTotal(answered === "0" ? r.total : null);
      })
      .catch((e: unknown) => {
        setErr(e);
        setRows([]);
        onTotal(null);
      });
  }, [answered, onTotal]);

  useEffect(() => {
    load();
  }, [load]);

  if (err !== null) return <ErrorPanel error={err} onRetry={load} />;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        {(["0", "1", "all"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onPick(k)}
            aria-current={answered === k ? "true" : undefined}
            className={`min-h-11 rounded-full px-3 text-xs font-bold ${
              answered === k
                ? "text-[var(--compat-orange-dark)] underline"
                : "text-sub"
            }`}
          >
            {k === "0" ? t.pending : k === "1" ? t.archived : t.allAlerts}
          </button>
        ))}
      </div>
      <div className="brand-wide-table-scroll">
        <table className="nexus-table">
          <thead>
            <tr>
              <th>{dict.messages.subject}</th>
              <th className="w-24">{t.from}</th>
              <th className="hidden w-40 md:table-cell">
                {dict.messages.timeCol}
              </th>
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((m) => (
              <tr key={m.id}>
                <td>
                  <details>
                    <summary className="cursor-pointer font-bold">
                      {m.subject}
                    </summary>
                    <p
                      className={
                        "mt-2 whitespace-pre-wrap rounded-[var(--r-sm)] " +
                        "border border-dashed border-[var(--compat-line)] " +
                        "bg-[var(--compat-cream)] p-2 text-sm"
                      }
                    >
                      {m.body}
                    </p>
                  </details>
                </td>
                <td className="text-ink">{m.username ?? "—"}</td>
                <td className="hidden text-xs text-sub md:table-cell">
                  {new Date(m.created_at).toLocaleString(dateLocale(locale))}
                </td>
              </tr>
            ))}
            {rows !== null && rows.length === 0 && (
              <tr>
                <td colSpan={3} className="py-6 text-center text-sub">
                  {t.emptyAlerts}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
