"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";

interface LoginEvent {
  created_at: string;
  ip: string | null;
  ok: boolean;
  user_agent: string;
  reason: number;
}

/** 登录历史（NP usercp security 口径）：最近 20 条只读表（时间/IP/结果/客户端） */
export function LoginHistory() {
  const { dict, locale } = useI18n();
  const t = dict.usercp.security;
  const [rows, setRows] = useState<LoginEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .get<LoginEvent[]>("/api/v1/me/logins")
      .then((d) => {
        setRows(d);
        setFailed(false);
      })
      .catch(() => {
        setRows([]);
        setFailed(true);
      });
  }, []);

  if (rows === null) return <p className="text-xs text-sub">…</p>;
  // 取不到历史不等于「没有登录记录」：空态会被读成没有可疑登录
  if (failed)
    return <p className="text-xs text-warn">{dict.common.loadFailed}</p>;
  if (rows.length === 0)
    return <p className="text-xs text-sub">{t.loginsEmpty}</p>;
  const reasonLabel = (r: number, ok: boolean) => {
    if (ok) return t.loginOk;
    return (
      (
        {
          1: t.loginBadPw,
          2: t.loginBad2fa,
          3: t.loginDormant,
          4: t.loginUnknown,
        } as Record<number, string>
      )[r] ?? t.loginFailed
    );
  };
  return (
    <div className="brand-wide-table-scroll">
      <table className="nexus-table">
        <thead>
        <tr>
        <th scope="col" className="colhead">{t.loginAt}</th>
        <th scope="col" className="colhead">IP</th>
        <th scope="col" className="colhead">{t.loginResult}</th>
        <th scope="col" className="colhead">{t.loginClient}</th>
        </tr>
        </thead>
      <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="num text-xs">
                {new Date(r.created_at).toLocaleString(dateLocale(locale))}
              </td>
              <td className="num text-xs">{r.ip ?? "—"}</td>
              <td
                className={`text-xs ${r.ok ? "text-[var(--success-text)]" : "text-coral"}`}
              >
                {reasonLabel(r.reason, r.ok)}
              </td>
              <td
                className="max-w-[280px] truncate text-xs text-sub"
                title={r.user_agent}
              >
                {r.user_agent || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
