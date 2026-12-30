"use client";

import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";

import { Payroll, PayrollTab } from "./admin-jixiao-payroll";
import { MemberActionsPanel } from "./admin-jixiao-members";
import { OverviewTables } from "./admin-jixiao-overview";

/** 选中页签：实心底 + 随表面位翻转的字色（原写 bg-sky + text-cloud，玄墨档
 *  白字压薄荷底不足；底直接取 .bg-sky 所接的表面位令牌，避开语义色类直写） */
const TAB_ON_CLS =
  "bg-[var(--accent-surface-strong)] text-[var(--text-on-accent)]";

/** 0106 绩效考核管理端补齐：
 *  岗位总览（本期登记/达标/发薪聚合 + 成员明细，双表拆至
 *  ./admin-jixiao-overview.tsx 绩效完善批）
 *  + 批量分配（一个岗位一次登记多名用户，工作组口径）
 *  + 发薪记录（status=1 行 + 发放方式 worker/self）。
 *  发薪记录 tab 拆至 ./admin-jixiao-payroll.tsx；
 *  成员管理（移除/手动结算）拆至 ./admin-jixiao-members.tsx（0482f）。
 *  期号切换（绩效完善批）：近 12 个月下拉，overview/payroll 同步切期。 */

export function AdminJixiao() {
  const { dict } = useI18n();
  const at = dict.adminJixiao;
  const [tab, setTab] = useState<"overview" | "assign" | "payroll">("overview");
  const [ov, setOv] = useState<{
    period: string;
    types: Parameters<typeof OverviewTables>[0]["types"];
    members: Parameters<typeof OverviewTables>[0]["members"];
  } | null>(null);
  const [pay, setPay] = useState<Payroll | null>(null);
  const [types, setTypes] = useState<{ id: number; name: string }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ type_id: "", user_ids: "" });
  const [period, setPeriod] = useState<string>("");

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 3500);
  };

  const load = useCallback(async (period?: string) => {
    try {
      const q = period ? `?period=${encodeURIComponent(period)}` : "";
      const [o, p, t] = await Promise.all([
        api.get<{
          period: string;
          types: Parameters<typeof OverviewTables>[0]["types"];
          members: Parameters<typeof OverviewTables>[0]["members"];
        }>(`/api/v1/admin/jixiao/overview${q}`),
        api.get<Payroll>(`/api/v1/admin/jixiao/payroll${q}`),
        api.get<{ id: number; name: string }[]>("/api/v1/admin/jixiao-types"),
      ]);
      setOv(o);
      setPay(p);
      setTypes(t);
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.loadFail);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  /** 近 12 个月期号（含当月，倒序）——站点时区 UTC+8 与后端口径一致 */
  const periodOptions = (() => {
    const now = new Date(Date.now() + 8 * 3600 * 1000);
    const out: string[] = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      );
    }
    return out;
  })();

  async function assignBatch() {
    const ids = form.user_ids
      .split(/[\s,;，；]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => n > 0);
    if (!form.type_id || ids.length === 0) {
      flash(at.pickTypeAndUsers);
      return;
    }
    setBusy(true);
    try {
      const r = await api.post<{ assigned: number[]; skipped_dup: number[] }>(
        "/api/v1/admin/jixiao/assign-batch",
        { type_id: Number(form.type_id), user_ids: ids },
      );
      const skip = r.skipped_dup.length
        ? fmt(at.skippedDup, { n: r.skipped_dup.length })
        : "";
      flash(fmt(at.assignedMsg, { n: r.assigned.length }) + skip);
      setForm({ type_id: form.type_id, user_ids: "" });
      await load(period || undefined);
    } catch (e) {
      flash(e instanceof ApiError ? e.message : at.assignFail);
    } finally {
      setBusy(false);
    }
  }

  const inp =
    "min-h-11 rounded-[var(--r-sm)] border border-line " +
    "bg-cloud px-2 font-mono text-sm outline-none focus:border-sky";
  const typeName = (tid: number) =>
    types.find((t) => t.id === tid)?.name ?? `#${tid}`;

  return (
    <MemberActionsPanel load={load} flash={flash}>
      <div className="flex flex-col gap-3">
        {msg && (
          <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-sm text-ink">
            {msg}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["overview", at.tabOverview],
              ["assign", at.tabAssign],
              ["payroll", at.tabPayroll],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className={
                "min-h-11 rounded-full px-4 text-xs font-bold " +
                `${tab === k ? TAB_ON_CLS : "border border-line"}`
              }
              aria-pressed={tab === k}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
          {ov && (
            <label className="ml-auto flex items-center gap-1.5 self-center text-xs text-sub">
              {at.periodSelect}
              <select
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value);
                  load(e.target.value || undefined);
                }}
                className="min-h-11 rounded-[var(--r-sm)] border border-line
                  bg-[var(--surface-page)] px-2 text-xs"
              >
                <option value="">
                  {fmt(at.periodLabel, { period: ov.period })}
                </option>
                {periodOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {tab === "overview" && ov && (
          <OverviewTables
            types={ov.types}
            members={ov.members}
            typeName={typeName}
          />
        )}

        {tab === "assign" && (
          <section className="brand-panel cmgmt-form p-4">
            <h2 className="mb-2 text-base font-bold">{at.assignTitle}</h2>
            <p className="mb-2 text-xs text-sub">{at.assignHint}</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-xs">
                {at.labelType}
                <select
                  value={form.type_id}
                  onChange={(e) =>
                    setForm({ ...form, type_id: e.target.value })
                  }
                  className={`${inp.replace("font-mono ", "")} w-40`}
                >
                  <option value="">{at.selectOne}</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs">
                {at.labelUserIds}
                <input
                  value={form.user_ids}
                  onChange={(e) =>
                    setForm({ ...form, user_ids: e.target.value })
                  }
                  placeholder="3, 5, 8"
                  className={`${inp} w-72`}
                />
              </label>
              <button
                className="brand-button"
                disabled={busy}
                onClick={assignBatch}
              >
                {at.assign}
              </button>
            </div>
          </section>
        )}

        {tab === "payroll" && pay && <PayrollTab pay={pay} />}
      </div>
    </MemberActionsPanel>
  );
}
