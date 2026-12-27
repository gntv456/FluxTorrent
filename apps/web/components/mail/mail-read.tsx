"use client";

/**
 * 阅读窗格调度（2026-12-23 重设计）：按视图把选中行交给对应的窗格。
 * 没选中 = 空态提示；选中但行已不在当前页（被删/被移走）= 同样空态。
 */

import { useEffect } from "react";
import { useI18n } from "@/i18n/client";
import { Icon } from "@/components/icons";
import { PmRead } from "./mail-read-pm";
import { TicketRead } from "./mail-read-ticket";
import { StaffRead } from "./mail-read-staff";
import { ThreadRead } from "./mail-read-thread";
import type { TextOf } from "./rows";
import type { Fetched } from "./use-mail-fetch";
import type { RawRows } from "./mail-state-types";
import type { MailView, NoteRow, PmRow, ThreadMsg, ThreadRow } from "./types";

export function MailRead({
  view,
  raw,
  selectedId,
  systemTitle,
  textOf,
  notes,
  threadMsgs,
  onRead,
  onThreadRead,
  onBack,
  onReply,
  onForward,
  onDelete,
  onChanged,
}: {
  view: MailView;
  raw: RawRows;
  selectedId: number | null;
  systemTitle: string;
  /** 系统通知按 kind 现取译文 */
  textOf: TextOf;
  /** 追问时间线（tickets 视图用；null = 加载中 / 不适用） */
  notes: Fetched<NoteRow>;
  /** 会话消息（replies 视图用） */
  threadMsgs: Fetched<ThreadMsg>;
  /** 打开一封未读私信即置已读 */
  onRead: (m: PmRow) => void;
  onThreadRead: (thread: ThreadRow, readN: number) => void;
  /** 窄屏返回列表（清 ?id=，不用 history.back——那是 replace 导航） */
  onBack: () => void;
  onReply: (m: PmRow) => void;
  onForward: (m: PmRow) => void;
  onDelete: (id: number) => void;
  /** 工单 / 队列 / 会话写操作后刷新 */
  onChanged: () => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const pm =
    raw?.kind === "pm" ? raw.rows.find((r) => r.id === selectedId) : null;
  const ticket =
    raw?.kind === "tickets" ? raw.rows.find((r) => r.id === selectedId) : null;
  const staff =
    raw?.kind === "staff" ? raw.rows.find((r) => r.id === selectedId) : null;
  const thread =
    raw?.kind === "threads"
      ? raw.rows.find((r) => r.other_id === selectedId)
      : null;
  // 会话窗格：管理组回信（replies）/ 会员私信（pm 主列表、sent）
  const threadKind: "staff" | "pm" = view === "replies" ? "staff" : "pm";

  /** 会话里的一条消息 → 写弹窗认的 PmRow（转发用；只填会用到的字段） */
  const toPmRow = (x: ThreadMsg): PmRow => ({
    id: x.id,
    counterpart: x.from_me ? null : x.sender_name,
    subject: x.subject,
    body: x.body,
    read_at: null,
    created_at: x.created_at,
  });

  // 置已读只认 id：同一封信重渲染不重复发 markread
  const pmId = pm?.id ?? null;
  const pmUnread = pm ? !!pm.unread : false;
  useEffect(() => {
    if (pmId !== null && pmUnread && pm) onRead(pm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pmId]);

  if (!pm && !ticket && !staff && !thread) {
    return (
      <div className="mail__read mail__empty">
        <Icon name="mail" size={36} />
        <p>{t.pickPrompt}</p>
      </div>
    );
  }
  return (
    <div className="mail__read">
      <div className="mail__read-back">
        <button
          type="button"
          className="mail__btn mail__btn--ghost mail__back"
          onClick={onBack}
        >
          <Icon name="chevronRight" size={16} className="mail__back-icon" />
          {t.back}
        </button>
      </div>
      {pm && (
        <PmRead
          row={pm}
          view={view}
          systemTitle={systemTitle}
          textOf={textOf}
          onReply={onReply}
          onForward={onForward}
          onDelete={onDelete}
        />
      )}
      {ticket && (
        <TicketRead
          key={ticket.id}
          ticket={ticket}
          notes={notes.rows}
          notesError={notes.error}
          onChanged={onChanged}
        />
      )}
      {staff && (
        <StaffRead
          key={`${view === "alerts" ? "alert" : "staff"}:${staff.id}`}
          row={staff}
          alerts={view === "alerts"}
          onChanged={onChanged}
        />
      )}
      {thread && (
        <ThreadRead
          key={`${threadKind}:${thread.other_id}`}
          thread={thread}
          msgs={threadMsgs.rows}
          msgsError={threadMsgs.error}
          rootName={systemTitle}
          kind={threadKind}
          view={view}
          onRead={onThreadRead}
          onSent={onChanged}
          onForward={(x) => onForward(toPmRow(x))}
          onDelete={onDelete}
        />
      )}
    </div>
  );
}
