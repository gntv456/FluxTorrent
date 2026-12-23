"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError, pagedGet } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { DeskTable } from "@/components/staff-box-desk";
import {
  DeskBulkBar,
  DeskFilterChips,
  PmView,
} from "@/components/staff-box-desk-bar";
import { useTicketEdit } from "@/components/staff-box-desk-edit";
import type { StaffMsg } from "@/components/staff-box-shared";
import { useStaffPm } from "@/components/staff-box-pm-hook";
import { StaffAlerts } from "@/components/staff-box-alerts";
import { StaffBoxTabs } from "@/components/staff-box-tabs";
import { useAlertTabCount } from "@/components/staff-box-alert-count";
import { useTicketUpdate } from "@/components/staff-box-ticket-hook";
import { useStaffBoxView } from "@/components/staff-box-view-hook";
import { ErrorPanel } from "@/components/ui/error-panel";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fmt } from "@/i18n/config";
import type { DeskFilter, StaffBoxView } from "@/lib/staffbox-view";

// 管理组信箱（staffbox.php 口径）：与管理组成员的往来短讯+回复。
// IA v2.3（2026-12-23）：「咨询工作台」与「工单」合并为「用户来信」——
// 两者是同一批行（permission IS NULL）的两个页签，一个只能答复、一个只能
// 改状态/指派。现在一张表全办：答复 + 状态 + 优先级 + 指派。
// 三视图状态以 URL 为唯一事实源（?view=desk|alerts|pm；desk 子筛选
// status=open|2|3，alerts 子筛选 answered / cat），解析与生成各只在
// lib/staffbox-view.ts。旧链接 ?view=ticket 落 desk（状态按 status 映射）。
// 页签数字：desk = 待办数（待答复），alerts = 待处理告警数。
// 拆件：tabs / view-hook / alert-count / shared / desk / desk-bar / desk-edit /
// alerts / pm / ticket-hook。

const NOTE_BAR =
  "rounded-[var(--r-md)] bg-[var(--sky-soft)] p-2 text-xs text-ink";
const COMPOSE_BTN =
  "min-h-[44px] rounded-[10px] border px-4 text-sm font-bold " +
  "leading-[2.75rem] active:scale-[0.97] " +
  "border-[var(--compat-orange-dark)] " +
  "bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] " +
  "text-[var(--text-on-accent)] shadow-[var(--shadow-hover)]";

export function StaffBox() {
  const { dict } = useI18n();
  const t = dict.staffbox;
  const tk = dict.ticket;
  const { state, setView } = useStaffBoxView();
  const view = state.view;
  const filter = state.deskFilter;
  const [deskRows, setDeskRows] = useState<StaffMsg[] | null>(null);
  const [deskTotal, setDeskTotal] = useState<number | null>(null);
  const [deskSel, setDeskSel] = useState<number[]>([]);
  const [answeringId, setAnsweringId] = useState<number | null>(null);
  const [answerText, setAnswerText] = useState("");
  const [deskErr, setDeskErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // P1：批量删除不可逆，需二次确认 + 数量提示
  const [askBulk, setAskBulk] = useState<"mark" | "delete" | null>(null);
  const edit = useTicketEdit();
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

  // 用户来信子筛选 → 后端 query：待答复走 open=1（新+处理中两态合集），
  // 待确认/已关闭走 status=单值。desk 面不再传 answered（状态即事实）。
  const deskQuery = useCallback(
    (f: DeskFilter) =>
      f === "open"
        ? "/api/v1/staffmessages?open=1"
        : `/api/v1/staffmessages?status=${f}`,
    [],
  );

  const load = useCallback(() => {
    setDeskErr(null);
    pagedGet<StaffMsg>(deskQuery(filter))
      .then((r) => {
        setDeskRows(r.items);
        setDeskTotal(r.total);
        setDeskSel([]);
      })
      .catch((e: unknown) => {
        setDeskErr(e);
        setDeskRows([]);
        setDeskTotal(null);
      });
  }, [filter, deskQuery]);

  useEffect(() => {
    load();
  }, [load]);

  async function sendAnswer(id: number) {
    if (!answerText.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.post("/api/v1/staffmessages/answer", {
        id,
        answer: answerText.trim(),
      });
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

  const upd = useTicketUpdate(
    tk.updated,
    dict.common.networkError,
    load,
    edit.close,
  );

  // 页签数字 = 待办数：desk 在「待答复」子筛选下显示 total（与
  // /me/badges.staff.staffbox 同口径 = answered=0）；alerts 走
  // useAlertTabCount（/me/badges 垫底 + 告警视图精确值覆盖）。
  const { alertTotal, onAlertTotal } = useAlertTabCount();
  const counts: Partial<Record<StaffBoxView, number | null>> = {
    desk: filter === "open" ? deskTotal : null,
    alerts: alertTotal,
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl">✉️ {t.title}</h2>
        <a
          href="/contactstaff"
          className={COMPOSE_BTN}
        >
          {t.composeLink}
        </a>
      </div>

      {/* 视图切换 + desk 子筛选（chips 在页签行右侧） */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StaffBoxTabs
          view={view}
          counts={counts}
          labels={{ desk: t.deskTab, alerts: t.alertTab, pm: t.pmTab }}
          onChange={(v) => setView({ view: v })}
        />
        {view === "desk" && (
          <DeskFilterChips
            filter={filter}
            onPick={(f) => setView({ deskFilter: f })}
          />
        )}
      </div>
      {view === "desk" && (
        <DeskBulkBar
          selCount={deskSel.length}
          busy={busy}
          onBulk={setAskBulk}
        />
      )}

      {/* ① 用户来信（staffmessages，permission IS NULL） */}
      {view === "desk" && deskErr !== null && (
        <ErrorPanel error={deskErr} onRetry={load} />
      )}
      {view === "desk" && deskErr === null && (
        <DeskTable
          deskRows={deskRows}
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
          editId={edit.editId}
          editForm={edit.form}
          setEditForm={edit.setForm}
          editBusy={upd.ticketBusy}
          onEditToggle={edit.toggle}
          onUpdate={(id) =>
            void upd.updateTicket(id, edit.form, edit.editAssignee)
          }
          onEditClose={edit.close}
        />
      )}

      {/* ② 系统告警（permission 非空：自动告警留档，与用户来信分栏） */}
      {view === "alerts" && (
        <StaffAlerts
          answered={state.answered}
          cat={state.cat}
          onTotal={onAlertTotal}
          onPick={(patch) => setView(patch)}
        />
      )}

      {msg && <p className="funbox__msg">{msg}</p>}
      {upd.ticketMsg && (
        <p
          className={NOTE_BAR}
          role="status"
        >
          {upd.ticketMsg}
        </p>
      )}

      {/* ③ 管理组私信（懒挂载，状态在 useStaffPm） */}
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
