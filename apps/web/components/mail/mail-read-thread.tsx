"use client";

/**
 * 「管理组回信」会话窗格（2026-12-23 重设计）：与一位管理组成员的往来
 * 消息按时间线展示 + 回复框。与工单不同：这是双向私信，没有状态机。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import { toastMailError } from "./mail-actions";
import { MarkdownRenderer } from "@/components/forum-markdown";
import type { ThreadMsg, ThreadRow } from "./types";

export function ThreadRead({
  thread,
  msgs,
  rootName,
  onSent,
}: {
  thread: ThreadRow;
  /** null = 加载中 */
  msgs: ThreadMsg[] | null;
  rootName: string;
  /** 发送成功后刷新会话与列表 */
  onSent: () => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const m = dict.messages;
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const who = thread.other_name ?? rootName;
  const fmt = (iso: string) => new Date(iso).toLocaleString(locale);

  // 打开会话即把对方发来的未读置已读（只发请求；列表由父层 reload 同步）
  useEffect(() => {
    const unread = (msgs ?? []).filter((x) => !x.from_me && x.unread);
    if (unread.length === 0) return;
    api
      .post("/api/v1/messages/markread", { ids: unread.map((x) => x.id) })
      .catch(() => undefined);
  }, [msgs]);

  async function send() {
    const text = body.trim();
    if (!text) return;
    setBusy(true);
    try {
      await api.post("/api/v1/messages", {
        to: who,
        subject: /^re:/i.test(thread.last_subject)
          ? thread.last_subject
          : `Re: ${thread.last_subject}`,
        body: text,
      });
      setBody("");
      toast.success(m.sentOk);
      onSent();
    } catch (e) {
      toastMailError(dict, e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="mail__read-head">
        <p className="mail__read-sub">{t.staffReplies}</p>
        <h2 className="mail__read-title">
          <a href={`/users/${encodeURIComponent(who)}`}>{who}</a>
        </h2>
        <div className="mail__read-meta">
          <span>
            {t.noteCount.replace("{n}", String(thread.n))}
          </span>
        </div>
      </header>
      <div className="mail__read-body">
        {msgs === null && <p className="mail__note-hint">…</p>}
        {msgs !== null && (
          <ol className="mail__tl">
            {msgs.map((x) => (
              <li
                key={x.id}
                className={`mail__tl-item mail__tl-item--${
                  x.from_me ? "me" : "user"
                }`}
              >
                <span className="mail__tl-head">
                  {x.from_me ? t.me : x.sender_name ?? who}
                  <time dateTime={x.created_at}>{fmt(x.created_at)}</time>
                </span>
                <div className="mail__tl-body">
                  <MarkdownRenderer source={x.body} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
      <footer className="mail__read-footer">
        <div className="mail__note">
          <textarea
            value={body}
            aria-label={m.reply}
            placeholder={m.replyBodyPh}
            disabled={busy}
            onChange={(e) => setBody(e.target.value)}
          />
          <div className="mail__note-row">
            <button
              type="button"
              className="mail__btn mail__btn--pri mail__btn--end"
              disabled={busy || body.trim().length === 0}
              onClick={() => void send()}
            >
              {m.send}
            </button>
          </div>
        </div>
      </footer>
    </>
  );
}
