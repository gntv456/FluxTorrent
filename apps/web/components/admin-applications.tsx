"use client";

import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { api, ApiError } from "@/lib/api-client";
import { ErrorPanel } from "@/components/ui/error-panel";

/** 申请制入站后台队列（0227）：待审优先排序，通过/拒绝可附备注。
 *  通过后端自动生成绑定邮箱的邀请码并邮件通知申请人。
 *  文案走 dict.adminApplications；工具名由外壳按 adminNav.applications 渲染。 */

interface ApplicationRow {
  id: number;
  username: string;
  email: string;
  proof_links: string;
  reason: string;
  status: number; // 0 待审 1 通过 2 拒绝
}

export function AdminApplications() {
  const { dict } = useI18n();
  const t = dict.adminApplications;
  const [rows, setRows] = useState<ApplicationRow[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const statusLabel = (s: number) =>
    s === 1 ? t.statusApproved : s === 2 ? t.statusRejected : t.statusPending;

  const load = useCallback(async () => {
    setErr(null);
    try {
      const r = await api.get<{ items: ApplicationRow[] }>(
        "/api/v1/admin/applications",
      );
      setRows(r.items ?? []);
    } catch (e) {
      setErr(e);
      setRows(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: number, action: "approve" | "reject") {
    setBusy(id);
    setMsg(null);
    try {
      const r = await api.post<{ invite_code: string | null }>(
        "/api/v1/admin/applications/decide",
        { id, action, note: notes[id] ?? "" },
      );
      setMsg(
        action === "approve"
          ? fmt(t.approvedMsg, { code: r.invite_code ?? "?" })
          : t.rejectedMsg,
      );
      await load();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : t.opFail);
    } finally {
      setBusy(null);
    }
  }

  if (!rows) {
    if (err !== null) return <ErrorPanel error={err} onRetry={load} />;
    return <p className="py-8 text-center text-sub">…</p>;
  }

  return (
    <section className="space-y-3">
      {/* 工具名与说明由外壳的 PageHeader 渲染（h1 + 副标题），这里不再重复标题 */}
      {msg && <p className="text-sm">{msg}</p>}
      {rows !== null && rows.length === 0 && (
        <p className="py-6 text-center text-sub">{t.empty}</p>
      )}
      {rows.map((a) => (
        <div key={a.id} className="brand-panel space-y-2 p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b>{a.username}</b>
            <span className="text-sub">{a.email}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                a.status === 0
                  ? "bg-warn/20"
                  : a.status === 1
                    ? "bg-mint/20"
                    : "bg-danger/20"
              }`}
            >
              {statusLabel(a.status)}
            </span>
          </div>
          <p className="text-xs text-sub">
            {t.proof}
            {a.proof_links
              .split(/\n|,|\s{2,}/)
              .filter(Boolean)
              .join(" ｜ ")}
          </p>
          <p className="text-xs">{a.reason}</p>
          {a.status === 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={notes[a.id] ?? ""}
                onChange={(e) =>
                  setNotes((p) => ({ ...p, [a.id]: e.target.value }))
                }
                placeholder={t.notePh}
                className="min-w-0 flex-1 rounded border border-line
                  px-2 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={busy === a.id}
                onClick={() => void decide(a.id, "approve")}
                className="min-h-11 rounded-full bg-sky-deep px-3 text-xs
                  font-bold text-[var(--text-on-accent)] disabled:opacity-50"
              >
                {t.approve}
              </button>
              <button
                type="button"
                disabled={busy === a.id}
                onClick={() => void decide(a.id, "reject")}
                className="min-h-11 rounded-full bg-coral px-3 text-xs
                  font-bold text-[var(--text-on-accent)] disabled:opacity-50"
              >
                {t.reject}
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
