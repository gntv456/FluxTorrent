"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { ErrorPanel } from "@/components/ui/error-panel";
import type { StaffMsg } from "@/components/staff-box-desk";

/** 系统告警面板（2026-12-22 分栏）：permission 非空的自动告警
 *  （staff_alert 等）只读留档，不再占用户咨询的未答复列表。 */
export function StaffAlerts() {
  const { dict, locale } = useI18n();
  const t = dict.staffbox;
  const [rows, setRows] = useState<StaffMsg[] | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const load = useCallback(() => {
    setErr(null);
    api
      .get<StaffMsg[]>("/api/v1/staffmessages?alerts=1")
      .then(setRows)
      .catch((e: unknown) => {
        setErr(e);
        setRows([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (err !== null) return <ErrorPanel error={err} onRetry={load} />;
  return (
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
  );
}
