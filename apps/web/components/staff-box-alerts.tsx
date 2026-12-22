"use client";

import { useCallback, useEffect, useState } from "react";
import { rawFetchHelpers } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { ErrorPanel } from "@/components/ui/error-panel";
import type { StaffMsg } from "@/components/staff-box-desk";
import { ALERT_CATS, parseFacets, type AlertCat } from "@/lib/staffbox-view";

/** 系统告警面板（2026-12-22 分栏）：permission 非空的自动告警
 *  （staff_alert 等）只读留档，不再占用户咨询的未答复列表。
 *  IA v2.2：子筛选由 URL 驱动（answered=0 待处理 / 1 已归档 / all 全部；
 *  cat= 分类，0577 alert_category）。分类 chips 的数字来自 `X-Facets`
 *  头（服务端与 total 同 WHERE 算出，Σchips == total 是结构性保证）；
 *  `other` 永远排最后——它是「有未登记 subject」的信号。
 *  页签数字：缺省「待处理」下回传 total（与 /me/badges.staff.alerts 同口径）。 */
export function StaffAlerts({
  answered,
  cat,
  onTotal,
  onPick,
}: {
  answered: "0" | "1" | "all";
  cat: AlertCat | "";
  /** 回传 total（X-Total-Count）；加载失败 / 非缺省筛选取 null */
  onTotal: (n: number | null) => void;
  /** 子筛选切换交回父级写 URL（URL 是唯一事实源） */
  onPick: (patch: {
    answered?: "0" | "1" | "all";
    cat?: AlertCat | "";
  }) => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.staffbox;
  const [rows, setRows] = useState<StaffMsg[] | null>(null);
  const [facets, setFacets] = useState<Record<string, number>>({});
  const [err, setErr] = useState<unknown>(null);

  const load = useCallback(() => {
    setErr(null);
    const p = new URLSearchParams({ alerts: "1" });
    if (answered !== "0") p.set("answered", answered);
    if (cat) p.set("cat", cat);
    // 走裸 fetch 而非 pagedGet：要同时读 X-Total-Count 与 X-Facets 两个头，
    // 而 pagedGet 的回收袋只收 total（被 message-center 共享，不动它）。
    // GET 不需要 CSRF；同源 cookie 自动携带。
    const headers: Record<string, string> = {};
    const lang = rawFetchHelpers.lang();
    if (lang) headers["Accept-Language"] = lang;
    fetch(`${rawFetchHelpers.base()}/api/v1/staffmessages?${p}`, {
      credentials: "include",
      cache: "no-store",
      headers,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        if (body.code !== 0) throw new Error(body.message ?? "error");
        const total = res.headers.get("x-total-count");
        setFacets(parseFacets(res.headers.get("x-facets")));
        setRows(body.data ?? []);
        onTotal(answered === "0" && !cat ? Number(total) : null);
      })
      .catch((e: unknown) => {
        setErr(e);
        setRows([]);
        onTotal(null);
      });
  }, [answered, cat, onTotal]);

  useEffect(() => {
    load();
  }, [load]);

  if (err !== null) return <ErrorPanel error={err} onRetry={load} />;
  const chip = (on: boolean) =>
    `min-h-11 rounded-full px-3 text-xs font-bold ${
      on ? "text-[var(--compat-orange-dark)] underline" : "text-sub"
    }`;
  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        {(["0", "1", "all"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onPick({ answered: k })}
            aria-current={answered === k ? "true" : undefined}
            className={chip(answered === k)}
          >
            {k === "0" ? t.pending : k === "1" ? t.archived : t.allAlerts}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1" data-facets="">
        <button
          type="button"
          onClick={() => onPick({ cat: "" })}
          aria-current={cat === "" ? "true" : undefined}
          className={chip(cat === "")}
        >
          {t.allCats}
        </button>
        {ALERT_CATS.map((c) => {
          const n = facets[c];
          // 只渲染有行的类：空类不占位；other 有行必现（排最后）
          if (n === undefined) return null;
          return (
            <button
              key={c}
              type="button"
              onClick={() => onPick({ cat: c })}
              aria-current={cat === c ? "true" : undefined}
              data-cat={c}
              className={chip(cat === c)}
            >
              {t.cats[c]}
              <span className="num ml-1 text-sub">
                ({n > 99 ? "99+" : n})
              </span>
            </button>
          );
        })}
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
