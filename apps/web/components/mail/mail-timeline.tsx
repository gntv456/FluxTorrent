"use client";

/**
 * 工单往来时间线（2026-12-23 重设计）：会员「我的工单」与员工「用户来信」
 * 共用——同一份数据（来信 → 追问 → 答复），只是称呼不同（会员说「我的
 * 来信 / 管理组答复」，员工说「用户来信 / 我的答复」）。
 *
 * 工单行只保留**最新**一次答复（answer 列被覆盖），历史答复不在行里；
 * 按时间把追问分到最新答复两侧——这是行数据能诚实呈现的全部。
 */

import { dateLocale } from "@/i18n/config";
import { useI18n } from "@/i18n/client";
import type { NoteRow } from "./types";

/** 追问按「早于 / 晚于最新答复」分两侧 */
export function splitNotes(
  notes: NoteRow[],
  lastAnswerAt: string | null,
): { before: NoteRow[]; after: NoteRow[] } {
  if (!lastAnswerAt) return { before: notes, after: [] };
  const ts = new Date(lastAnswerAt).getTime();
  return {
    before: notes.filter((n) => new Date(n.created_at).getTime() <= ts),
    after: notes.filter((n) => new Date(n.created_at).getTime() > ts),
  };
}

export function TicketTimeline({
  body,
  createdAt,
  notes,
  answer,
  answeredAt,
  answeredBy,
  staff,
}: {
  /** 来信正文 */
  body: string;
  createdAt: string;
  /** 追问（null = 加载中） */
  notes: NoteRow[] | null;
  answer: string | null;
  /** 最近一次答复时间（不是首次 answered_at——第二轮答复不刷新它） */
  answeredAt: string | null;
  answeredBy?: string | null;
  /** true = 员工视角（称呼不同） */
  staff: boolean;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(dateLocale(locale));
  const { before, after } = notes
    ? splitNotes(notes, answeredAt)
    : { before: [], after: [] };
  const letterLabel = staff ? t.inbox : t.myLetter;
  const noteLabel = staff ? t.userNote : t.myNote;
  const answerLabel = staff ? t.myAnswer : t.staffAnswer;

  return (
    <ol className="mail__tl">
      <TlItem kind="letter" label={letterLabel} time={createdAt} fmt={fmt}>
        {body}
      </TlItem>
      {notes === null && <li className="mail__note-hint">…</li>}
      {before.map((n, i) => (
        <TlItem
          key={n.id}
          kind="user"
          label={`${noteLabel} #${i + 1}`}
          time={n.created_at}
          fmt={fmt}
        >
          {n.body}
        </TlItem>
      ))}
      {answer && (
        <TlItem
          kind="staff"
          label={answerLabel}
          time={answeredAt ?? createdAt}
          fmt={fmt}
          extra={answeredBy ?? undefined}
        >
          {answer}
        </TlItem>
      )}
      {after.map((n, i) => (
        <TlItem
          key={n.id}
          kind="user"
          label={`${noteLabel} #${before.length + i + 1}`}
          time={n.created_at}
          fmt={fmt}
        >
          {n.body}
        </TlItem>
      ))}
    </ol>
  );
}

function TlItem({
  kind,
  label,
  time,
  fmt,
  extra,
  children,
}: {
  kind: "letter" | "user" | "staff";
  label: string;
  time: string;
  fmt: (iso: string) => string;
  extra?: string;
  children: React.ReactNode;
}) {
  return (
    <li className={`mail__tl-item mail__tl-item--${kind}`}>
      <span className="mail__tl-head">
        {label}
        <time dateTime={time}>{fmt(time)}</time>
        {extra && <span>· {extra}</span>}
      </span>
      <div className="mail__tl-body">{children}</div>
    </li>
  );
}
