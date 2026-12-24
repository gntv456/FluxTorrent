"use client";

/**
 * 「我的工单」阅读窗格（2026-12-23 重设计）：时间线 + 追问输入 + 确认关闭。
 *
 * 追问规则与后端 ticket_note.rs 同一口径：状态 1/2 可追问；有未答复追问
 * 时不能再追加；答复后状态回 1（后端做），前端只按 note_pending 决定
 * 输入框是否禁用。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toastMailError } from "./mail-actions";
import { badgeText } from "./mail-list";
import { ticketBadge } from "./rows";
import { TicketTimeline } from "./mail-timeline";
import type { NoteRow, TicketRow } from "./types";

/** 追问正文上限（与后端 NOTE_MAX_CHARS 同值） */
export const NOTE_MAX = 2000;

/** 当前能不能追问：状态 1/2 且没有未答复的追问 */
export function canFollowUp(t: TicketRow): boolean {
  const open = t.ticket_status === 1 || t.ticket_status === 2;
  return open && t.note_pending === 0;
}

/** 当前不能追问的原因（可追问时为 null） */
export function followUpBlock(
  t: TicketRow,
  m: {
    closed: string;
    waitFirstReply: string;
    notePendingHint: string;
  },
): string | null {
  if (t.ticket_status === 3) return m.closed;
  if (t.ticket_status === 0) return m.waitFirstReply;
  if (t.note_pending > 0) return m.notePendingHint;
  return null;
}

export function TicketRead({
  ticket,
  notes,
  notesError,
  onChanged,
}: {
  ticket: TicketRow;
  /** 追问时间线（父层按需拉；null = 还在加载） */
  notes: NoteRow[] | null;
  /** 追问时间线拉取失败：空数组不是「没有追问」，要给重试 */
  notesError: boolean;
  /** 追问 / 确认关闭成功后刷新列表与时间线 */
  onChanged: () => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [askClose, setAskClose] = useState(false);
  const badge = ticketBadge(ticket.ticket_status);
  const block = followUpBlock(ticket, t);
  const over = body.length > NOTE_MAX;
  const statusText = badge ? badgeText(badge.kind, t) : "";
  const fmt = (iso: string) => new Date(iso).toLocaleString(locale);

  // 换单必须清本地草稿：这个组件不按 ticket.id 重挂，A 单写一半的字会带进 B 单。
  useEffect(() => {
    setBody("");
    setAskClose(false);
  }, [ticket.id]);

  async function run(
    fn: () => Promise<unknown>,
    okMsg: string,
  ): Promise<boolean> {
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

  const sendNote = () => {
    const text = body.trim();
    if (!text || over) return;
    void run(
      () =>
        api.post("/api/v1/me/staffmessages/note", {
          id: ticket.id,
          body: text,
        }),
      t.noteSentOk,
    ).then((ok) => {
      if (ok) setBody("");
    });
  };

  return (
    <>
      <header className="mail__read-head">
        <p className="mail__read-sub">
          {t.ticketMeta.replace("{id}", String(ticket.id)).replace(
            "{status}",
            statusText,
          )}
        </p>
        <h2 className="mail__read-title">{ticket.subject}</h2>
        <div className="mail__read-meta">
          {badge && (
            <span className={`mail__badge mail__badge--${badge.tone}`}>
              {statusText}
            </span>
          )}
          <time dateTime={ticket.created_at}>{fmt(ticket.created_at)}</time>
          {ticket.ticket_status === 2 && (
            <span className="mail__read-actions">
              <button
                type="button"
                className="mail__btn mail__btn--pri"
                disabled={busy}
                onClick={() => setAskClose(true)}
              >
                {t.confirmClose}
              </button>
            </span>
          )}
        </div>
      </header>
      <div className="mail__read-body">
        <TicketTimeline
          body={ticket.body}
          createdAt={ticket.created_at}
          notes={notes}
          answer={ticket.answer}
          answeredAt={ticket.last_answer_at ?? ticket.answered_at}
          staff={false}
        />
        {notesError && (
          <button
            type="button"
            className="mail__btn mail__btn--ghost mail__btn--sm"
            onClick={onChanged}
          >
            {t.loadFailed}
          </button>
        )}
        {ticket.ticket_status === 2 && (
          <p className="mail__note-hint mail__note-hint--gap">
            {t.confirmCloseHint}
          </p>
        )}
      </div>
      {(ticket.ticket_status === 1 || ticket.ticket_status === 2) && (
        <footer className="mail__read-footer">
          <div className="mail__note">
            <textarea
              value={body}
              maxLength={NOTE_MAX + 1}
              aria-label={t.myNote}
              placeholder={t.notePh}
              disabled={!!block || busy}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="mail__note-row">
              <span
                className={`mail__note-hint${
                  block ? " mail__note-hint--warn" : ""
                }`}
              >
                {block ??
                  (over ? `${body.length}/${NOTE_MAX}` : t.noteLimitHint)}
              </span>
              <span className="mail__note-count">
                {body.length}/{NOTE_MAX}
              </span>
              <button
                type="button"
                className="mail__btn mail__btn--pri"
                disabled={!!block || busy || over || body.trim().length === 0}
                onClick={sendNote}
              >
                {t.noteSend}
              </button>
            </div>
          </div>
        </footer>
      )}
      <ConfirmDialog
        open={askClose}
        onClose={() => setAskClose(false)}
        onConfirm={() => {
          setAskClose(false);
          void run(
            () =>
              api.post("/api/v1/me/staffmessages/confirm", {
                id: ticket.id,
              }),
            t.closed,
          );
        }}
        tone="neutral"
        title={t.confirmClose}
        message={t.confirmCloseHint}
        confirmLabel={t.confirmClose}
        busy={busy}
      />
    </>
  );
}
