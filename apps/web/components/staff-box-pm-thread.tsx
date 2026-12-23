"use client";

import { BTN_XS_GHOST } from "@/lib/ui-classes";

import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import type { PmThreadMsg } from "@/components/staff-box-shared";

/** 管理组私信·展开态（IA v2.4 从 staff-box-pm.tsx 拆出守 300 行）：
 *  一个会话的往来消息 + 回复表单。会话列表本体在 staff-box-pm.tsx。 */

const MSG_BOX_CLS =
  "flex flex-col gap-1 rounded-[var(--r-sm)] border " +
  "border-[var(--border-soft)] px-3 py-2";

/** 展开的会话里的消息（最新在上；我发的靠右带浅底，对方发来的靠左） */
export function PmThreadMsgs({
  msgs,
  otherId,
  otherName,
  onReply,
}: {
  msgs: PmThreadMsg[] | null;
  otherId: number;
  otherName: string | null;
  onReply: (otherId: number, otherName: string | null, m: PmThreadMsg) => void;
}) {
  const { dict, locale } = useI18n();
  const s = dict.staffbox;
  if (msgs === null) {
    return <p className="text-xs text-sub">…</p>;
  }
  if (msgs.length === 0) {
    return <p className="text-xs text-sub">{s.empty}</p>;
  }
  return (
    <ol className="flex flex-col gap-2">
      {msgs.map((m) => (
        <li
          key={m.id}
          className={`${MSG_BOX_CLS} ${
            m.from_me ? "items-end bg-[var(--accent-soft)]" : "items-start"
          }`}
          data-from-me={m.from_me ? "1" : "0"}
        >
          <span className="text-xs text-[var(--text-faint)]">
            <b className="text-ink">
              {m.from_me ? s.pmMe : m.sender_name ?? otherName ?? "Staff"}
            </b>
            {" · "}
            {new Date(m.created_at).toLocaleString(dateLocale(locale))}
          </span>
          <p className="whitespace-pre-wrap text-sm text-ink">{m.body}</p>
          <button
            type="button"
            // 回复对象 = 会话对方（不是这条消息的 receiver——对着自己
            // 发的那条点回复时 receiver 是我自己）
            onClick={() => onReply(otherId, otherName, m)}
            className={BTN_XS_GHOST}
          >
            ↩ {dict.messages.reply}
          </button>
        </li>
      ))}
    </ol>
  );
}

export function PmReplyForm({
  replyTo,
  replyBody,
  setReplyBody,
  busy,
  onSubmit,
  onClose,
}: {
  replyTo: { other_name: string | null; subject: string } | null;
  replyBody: string;
  setReplyBody: (v: string) => void;
  busy: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}) {
  const { dict } = useI18n();
  if (!replyTo) return null;
  return (
    <section className="brand-panel" data-pm-reply-form>
      <header className="brand-panel__head">
        <h2>
          ↩ {dict.messages.reply} · {replyTo.other_name ?? "Staff"} —{" "}
          {replyTo.subject}
        </h2>
        <button type="button" className={BTN_XS_GHOST} onClick={onClose}>
          ✕
        </button>
      </header>
      <form
        className="flex flex-col gap-3 px-4 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(e);
        }}
      >
        <textarea
          rows={4}
          value={replyBody}
          onChange={(e) => setReplyBody(e.target.value)}
          className={
            "min-h-[44px] w-full rounded-[var(--r-sm)] border " +
            "border-[var(--compat-line)] bg-[var(--compat-paper)] " +
            "px-3 py-2 text-sm text-ink outline-none " +
            "focus:border-[var(--compat-orange)]"
          }
        />
        <button
          type="submit"
          className="brand-button self-start disabled:opacity-50"
          disabled={busy || !replyBody.trim()}
        >
          {dict.messages.send}
        </button>
      </form>
    </section>
  );
}
