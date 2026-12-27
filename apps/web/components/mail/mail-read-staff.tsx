"use client";

/**
 * 员工队列阅读窗格（2026-12-23 重设计）：用户来信 = 时间线 + 答复 + 状态 /
 * 优先级 / 指派；系统告警 = 只读 + 归档。
 *
 * 答复走 /staffmessages/answer（后端发 PM + 回写 + 推到 2=待确认）；状态 /
 * 优先级 / 指派走 /stafftickets/update——指派「未改不发」：后端把 `assign:
 * ""` 当作清指派，只想改优先级时不能把指派悄悄清掉（2026-12-23 实测坑）。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import { toastMailError } from "./mail-actions";
import { badgeText } from "./mail-list";
import { TicketTimeline } from "./mail-timeline";
import { ticketBadge } from "./rows";
import { useTicketNotes } from "./use-mail-fetch";
import type { StaffRow } from "./types";

export function StaffRead({
  row,
  alerts,
  onChanged,
}: {
  row: StaffRow;
  alerts: boolean;
  onChanged: () => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const tk = dict.ticket;
  const highPrio = row.priority >= tk.priorityNames.length - 1;
  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(locale) : "";
  const badge = ticketBadge(row.ticket_status, true);
  const [answer, setAnswer] = useState("");
  const [assign, setAssign] = useState(row.assigned_to ?? "");
  const [prio, setPrio] = useState(String(row.priority));
  const [busy, setBusy] = useState(false);
  const [notesTick, setNotesTick] = useState(0);
  // 追问拉取复用会员侧同一个 hook（staff=true 走员工读口）：此前这里手写了
  // 一份、失败时 setNotes([])，与「没有追问」分不开——两份实现漏改一份的典型。
  const notesFetched = useTicketNotes(alerts ? null : row.id, true, notesTick);
  const notes = alerts ? [] : notesFetched.rows;
  const notesError = notesFetched.error;
  useEffect(() => {
    setAssign(row.assigned_to ?? ""); setPrio(String(row.priority));
  }, [row.assigned_to, row.priority]);
  // 答复草稿只随换单清空（quiet reload 不再卸载组件，改优先级要把草稿留着）。
  useEffect(() => { setAnswer(""); }, [row.id]);

  async function run(fn: () => Promise<unknown>, okMsg: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(okMsg);
      onChanged();
      return true;
    } catch (e) {
      toastMailError(dict, e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const sendAnswer = () =>
    void run(
      () =>
        api.post("/api/v1/staffmessages/answer", {
          id: row.id,
          answer: answer.trim(),
        }),
      t.answerOk,
    ).then((ok) => ok && setAnswer(""));

  /** 状态流转：只发改动的字段；指派与当前值相同不发 */
  const update = (status?: number) => {
    const body: Record<string, number | string> = { id: row.id };
    if (status !== undefined) body.ticket_status = status;
    if (Number(prio) !== row.priority) body.priority = Number(prio);
    if (assign.trim() !== (row.assigned_to ?? "")) body.assign = assign.trim();
    return run(() => api.post("/api/v1/stafftickets/update", body), t.assignOk);
  };

  const archive = () =>
    run(
      () => api.post("/api/v1/staffmessages/alerts/archive", { ids: [row.id] }),
      t.archiveOk.replace("{n}", "1"),
    );

  return (
    <>
      <header className="mail__read-head">
        <p className="mail__read-sub">
          {alerts ? t.alerts : t.inbox} · #{row.id}
          {highPrio && (
            <span className="mail__prio"> · {t.priorityHigh}</span>
          )}
        </p>
        <h2 className="mail__read-title">{row.subject}</h2>
        <div className="mail__read-meta">
          {!alerts && badge && (
            <span className={`mail__badge mail__badge--${badge.tone}`}>
              {badgeText(badge.kind, t)}
            </span>
          )}
          <span>
            {t.from}:{" "}
            {row.username ? (
              <a href={`/users/${row.user_id}`}>
                {row.username}
              </a>
            ) : (
              t.sysSender
            )}
          </span>
          <time dateTime={row.created_at}>{fmt(row.created_at)}</time>
          {row.note_pending > 0 && (
            <span className="mail__badge mail__badge--wait">
              {t.reopenAfterNote}
            </span>
          )}
          {alerts && (
            <span className="mail__read-actions">
              <button
                type="button"
                className="mail__btn"
                disabled={busy || row.alert_state === 1}
                onClick={() => void archive()}
              >
                {t.archive}
              </button>
            </span>
          )}
        </div>
      </header>
      <div
        className={`mail__read-body${
          alerts ? " mail__read-body--flat" : ""
        }`}
      >
        {alerts ? (
          row.body
        ) : (
          <TicketTimeline
            body={row.body}
            createdAt={row.created_at}
            notes={notes}
            answer={row.answer}
            answeredAt={row.last_answer_at ?? row.answered_at}
            answeredBy={row.answered_by}
            staff
          />
        )}
        {notesError && (
          <button
            type="button"
            className="mail__btn mail__btn--ghost mail__btn--sm"
            onClick={() => setNotesTick((x) => x + 1)}
          >
            {t.loadFailed}
          </button>
        )}
      </div>
      {!alerts && (
        <StaffFoot
          row={row}
          busy={busy}
          answer={answer}
          setAnswer={setAnswer}
          assign={assign}
          setAssign={setAssign}
          prio={prio}
          setPrio={setPrio}
          onAnswer={() => void sendAnswer()}
          onUpdate={(s) => void update(s)}
        />
      )}
    </>
  );
}

/** 员工动作区：答复框 + 优先级 / 指派 + 状态流转（拆出守 300 行） */
function StaffFoot({
  row, busy, answer, setAnswer, assign, setAssign, prio, setPrio,
  onAnswer, onUpdate,
}: {
  row: StaffRow;
  busy: boolean;
  answer: string;
  setAnswer: (s: string) => void;
  assign: string;
  setAssign: (s: string) => void;
  prio: string;
  setPrio: (s: string) => void;
  onAnswer: () => void;
  onUpdate: (status?: number) => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const tk = dict.ticket;
  return (
    <footer className="mail__read-footer">
      <div className="mail__note">
        <textarea
          value={answer}
          aria-label={t.answerPh}
          placeholder={t.answerPh}
          disabled={busy || row.answered === 1}
          onChange={(e) => setAnswer(e.target.value)}
        />
        <div className="mail__note-row">
          <label className="mail__note-hint">
            {tk.priority}
            <select
              className="mail__sel"
              value={prio}
              disabled={busy}
              onChange={(e) => setPrio(e.target.value)}
            >
              {tk.priorityNames.map((p, i) => (
                <option key={i} value={i}>
                  {i} {p}
                </option>
              ))}
            </select>
          </label>
          <label className="mail__note-hint">
            {tk.assignedTo}
            <input
              className="mail__sel mail__sel--text"
              value={assign}
              placeholder={t.assignPh}
              disabled={busy}
              onChange={(e) => setAssign(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="mail__btn"
            disabled={busy}
            onClick={() => onUpdate()}
          >
            {tk.updateBtn}
          </button>
        </div>
        <div className="mail__note-row">
          {row.ticket_status === 3 ? (
            <button
              type="button"
              className="mail__btn"
              disabled={busy}
              onClick={() => onUpdate(1)}
            >
              {t.reopenTicket}
            </button>
          ) : (
            <>
              {row.ticket_status < 2 && (
                <button
                  type="button"
                  className="mail__btn"
                  disabled={busy}
                  onClick={() => onUpdate(1)}
                >
                  {t.setProgress}
                </button>
              )}
              <button
                type="button"
                className="mail__btn mail__btn--danger"
                disabled={busy}
                onClick={() => onUpdate(3)}
              >
                {t.closeTicket}
              </button>
            </>
          )}
          <button
            type="button"
            className="mail__btn mail__btn--pri mail__btn--end"
            disabled={busy || answer.trim().length === 0 || row.answered === 1}
            onClick={onAnswer}
          >
            {t.answerSend}
          </button>
        </div>
        {row.note_n > 0 && (
          <p className="mail__note-hint">
            {t.noteCount.replace("{n}", String(row.note_n))}
          </p>
        )}
      </div>
    </footer>
  );
}
