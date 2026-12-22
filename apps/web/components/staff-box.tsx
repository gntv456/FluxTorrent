"use client";

import { useEffect, useState } from "react";
import { api, ApiError, pagedGet } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { DeskTable, type StaffMsg } from "@/components/staff-box-desk";
import { useStaffTickets } from "@/components/staff-box-ticket-hook";
import { PmList, PmReplyForm } from "@/components/staff-box-pm";
import { useStaffPm } from "@/components/staff-box-pm-hook";
import { StaffAlerts } from "@/components/staff-box-alerts";
import { StaffBoxTabs } from "@/components/staff-box-tabs";
import { useAlertTabCount } from "@/components/staff-box-alert-count";
import { TicketPanel } from "@/components/staff-box-tickets";
import { useStaffBoxView } from "@/components/staff-box-view-hook";
import { ErrorPanel } from "@/components/ui/error-panel";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fmt } from "@/i18n/config";
import type { StaffBoxView } from "@/lib/staffbox-view";

// 管理组信箱（staffbox.php 口径）：与管理组成员的往来短讯+回复。
// 0078 工单化：工单视图（stafftickets 四态流转+指派+优先级）。
// IA v2.2（2026-12-22）：四视图状态以 URL 为唯一事实源（?view=desk|alerts|
// ticket|pm，子筛选 answered / status / cat 各用独立参数；解析与生成各只在
// lib/staffbox-view.ts）；页签数字 = 列表接口 X-Total-Count。
// 拆件：tabs / view-hook / alert-count / desk / alerts / tickets / pm。

export function StaffBox() {
  const { dict } = useI18n();
  const t = dict.staffbox;
  const tk = dict.ticket;
  const { state, setView } = useStaffBoxView();
  const view = state.view;
  const deskTab: 0 | 1 = state.answered === "1" ? 1 : 0;
  const [deskRows, setDeskRows] = useState<StaffMsg[] | null>(null);
  const [deskTotal, setDeskTotal] = useState<number | null>(null);
  const [deskSel, setDeskSel] = useState<number[]>([]);
  const [answeringId, setAnsweringId] = useState<number | null>(null);
  const [answerText, setAnswerText] = useState("");
  const tkState = useStaffTickets(
    tk.updated,
    dict.common.networkError,
    state.ticketStatus,
  );
  const {
    ticketRows, ticketErr, loadTickets, ticketTotal, ticketMsg, ticketBusy,
    ticketEdit, setTicketEdit, ticketForm, setTicketForm,
    updateTicket,
  } = tkState;
  const [deskErr, setDeskErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // P1：批量删除不可逆，需二次确认 + 数量提示
  const [askBulk, setAskBulk] = useState<"mark" | "delete" | null>(null);
  // pm 视图懒挂载（IA v2.2）：只在切到 pm 时才拉 /messages/staff
  const pm = useStaffPm(dict.common.networkError, dict.common.loadFailed);
  const [pmMounted, setPmMounted] = useState(false);
  useEffect(() => {
    if (view === "pm" && !pmMounted) {
      setPmMounted(true);
      pm.load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const load = () => {
    setDeskErr(null);
    pagedGet<StaffMsg>(`/api/v1/staffmessages?answered=${deskTab}`)
      .then((r) => { setDeskRows(r.items); setDeskTotal(r.total); setDeskSel([]); })
      .catch((e: unknown) => { setDeskErr(e); setDeskRows([]); setDeskTotal(null); });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dict, deskTab]);

  useEffect(() => {
    if (view === "ticket") loadTickets();
  }, [view, loadTickets]);

  async function sendAnswer(id: number) {
    if (!answerText.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/staffmessages/answer", { id, answer: answerText.trim() });
      setMsg(dict.messages.sentOk);
      setAnsweringId(null);
      setAnswerText("");
      load();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : dict.common.networkError);
    } finally {
      setBusy(false);
    }
  }

  async function bulkDesk(action: "mark" | "delete") {
    if (deskSel.length === 0) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/staffmessages/${action}`, { ids: deskSel });
      // 成功反馈（此前零提示，玩家只能靠列表刷新自行比对）
      setMsg(fmt(dict.review.modDone, {}) + `（${deskSel.length}）`);
      load();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : dict.common.networkError);
    } finally {
      setBusy(false);
    }
  }

  // 页签数字：desk 只在「未答复」子筛选下显示（已答复数字无待办语义）；
  // alerts 走 useAlertTabCount（/me/badges 垫底 + 告警视图精确值覆盖）；
  // ticket 由 useStaffTickets 回传。
  const { alertTotal, onAlertTotal } = useAlertTabCount();
  const counts: Partial<Record<StaffBoxView, number | null>> = {
    desk: deskTab === 0 ? deskTotal : null,
    alerts: alertTotal,
    ticket: ticketTotal,
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl">✉️ {t.title}</h2>
        <a
          href="/contactstaff"
          className="min-h-[44px] rounded-[10px] border border-[var(--compat-orange-dark)] bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] px-4 text-sm font-bold leading-[2.75rem] text-[var(--text-on-accent)] shadow-[var(--shadow-hover)] active:scale-[0.97]"
        >
          {t.composeLink}
        </a>
      </div>

      {/* 视图切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StaffBoxTabs
          view={view}
          counts={counts}
          labels={{ desk: t.deskTab, alerts: t.alertTab, ticket: tk.tab, pm: t.pmTab }}
          onChange={(v) => setView({ view: v })}
        />
        {view === "desk" && (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView({ answered: "0" })}
              className={`min-h-11 rounded-full px-3 text-xs font-bold ${deskTab === 0 ? "text-[var(--compat-orange-dark)] underline" : "text-sub"}`}
            >
              {t.pending}
            </button>
            <button
              type="button"
              onClick={() => setView({ answered: "1" })}
              className={`min-h-11 rounded-full px-3 text-xs font-bold ${deskTab === 1 ? "text-[var(--compat-orange-dark)] underline" : "text-sub"}`}
            >
              {t.answered}
            </button>
          </span>
        )}
      </div>
      {view === "desk" && (
        <div className="flex gap-2 text-xs">
          <button
            type="button"
            disabled={deskSel.length === 0 || busy}
            onClick={() => setAskBulk("mark")}
            className="min-h-11 rounded-full border border-[var(--compat-line)] px-3 font-bold disabled:opacity-40"
          >
            ✓ {t.mark}
          </button>
          <button
            type="button"
            disabled={deskSel.length === 0 || busy}
            onClick={() => setAskBulk("delete")}
            className="min-h-11 rounded-full border border-[var(--danger-border)] px-3 font-bold text-[var(--danger-text)] disabled:opacity-40"
          >
            🗑 {t.del}
          </button>
        </div>
      )}

      {/* ① 咨询工作台（staffmessages） */}
      {view === "desk" && deskErr !== null && (
        <ErrorPanel error={deskErr} onRetry={load} />
      )}
      {view === "desk" && deskErr === null && (
        <DeskTable
          deskRows={deskRows}
          deskTab={deskTab}
          deskSel={deskSel}
          onToggle={(id, on) =>
            setDeskSel((s2) => (on ? [...s2, id] : s2.filter((x) => x !== id)))
          }
          answeringId={answeringId}
          answerText={answerText}
          setAnsweringId={setAnsweringId}
          setAnswerText={setAnswerText}
          busy={busy}
          onSendAnswer={(id) => void sendAnswer(id)}
        />
      )}

      {/* ② 系统告警（permission 非空：自动告警留档，与用户咨询分栏） */}
      {view === "alerts" && (
        <StaffAlerts
          answered={state.answered}
          cat={state.cat}
          onTotal={onAlertTotal}
          onPick={(patch) => setView(patch)}
        />
      )}

      {/* ③ 工单（stafftickets 四态流转） */}
      {view === "ticket" && ticketErr !== null && (
        <ErrorPanel error={ticketErr} onRetry={loadTickets} />
      )}
      {view === "ticket" && ticketErr === null && (
        <TicketPanel
          tk={tk}
          ticketStatus={state.ticketStatus}
          setTicketStatus={(s) =>
            setView({ ticketStatus: s as "" | "0" | "1" | "2" | "3" })
          }
          ticketRows={ticketRows}
          ticketMsg={ticketMsg}
          ticketEdit={ticketEdit}
          onEditToggle={(id) => {
            setTicketEdit(ticketEdit === id ? null : id);
            setTicketForm({ priority: "", ticket_status: "", assign: "" });
          }}
          ticketForm={ticketForm}
          setTicketForm={setTicketForm}
          ticketBusy={ticketBusy}
          onUpdate={(id) => void updateTicket(id)}
        />
      )}

      {msg && <p className="funbox__msg">{msg}</p>}

      {/* ④ 管理组私信（懒挂载，状态在 useStaffPm） */}
      {view === "pm" && pmMounted && (
        <PmView pm={pm} emptyLabel={t.empty} sentOk={dict.messages.sentOk} />
      )}
      <ConfirmDialog
        open={askBulk !== null}
        onClose={() => setAskBulk(null)}
        onConfirm={() => {
          const a = askBulk;
          setAskBulk(null);
          if (a) void bulkDesk(a);
        }}
        tone={askBulk === "delete" ? "danger" : "neutral"}
        title={dict.review.confirmBulkDeleteTitle}
        message={fmt(dict.review.confirmBulkDeleteBody, { n: deskSel.length })}
        busy={busy}
      />
    </section>
  );
}

/** pm 视图渲染壳（列表 + 回复表单），把 hook 状态映射到既有 PmList / PmReplyForm。 */
function PmView({
  pm, emptyLabel, sentOk,
}: {
  pm: ReturnType<typeof useStaffPm>;
  emptyLabel: string;
  sentOk: string;
}) {
  if (pm.err) return <p className="funbox__empty">{pm.err}</p>;
  if (pm.rows === null) return <p className="funbox__empty">…</p>;
  if (pm.rows.length === 0) {
    return <p className="funbox__empty">{emptyLabel}</p>;
  }
  return (
    <>
      <PmList
        rows={pm.rows}
        openId={pm.openId}
        onToggleOpen={(id) => pm.setOpenId(pm.openId === id ? null : id)}
        onReply={(m) => { pm.setReplyTo(m); pm.setReplyBody(""); }}
      />
      {pm.replyTo && (
        <PmReplyForm
          replyTo={pm.replyTo}
          replyBody={pm.replyBody}
          setReplyBody={pm.setReplyBody}
          busy={pm.busy}
          onSubmit={() => void pm.sendReply(sentOk)}
          onClose={() => pm.setReplyTo(null)}
        />
      )}
    </>
  );
}
