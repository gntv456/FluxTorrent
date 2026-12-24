"use client";

/**
 * 会话阅读窗格（2026-12-23 重设计；IA v2.5 泛化给会员私信）：与某个人的
 * 往来消息按时间线展示 + 底部内联回复框。
 *
 * 两种会话共用同一副骨架，只差接口与动作：
 * - `kind="staff"`：管理组回信（`/messages/staff?with=`），只有回复；
 * - `kind="pm"`：会员私信（`/messages/with?other=`），每条消息可转发 /
 *   删除。与工单不同：这是双向私信，没有状态机。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import { toastMailError } from "./mail-actions";
import { MarkdownRenderer } from "@/components/forum-markdown";
import type { MailView, ThreadMsg, ThreadRow } from "./types";

export function ThreadRead({
  thread,
  msgs,
  msgsError,
  rootName,
  kind,
  view,
  onRead,
  onSent,
  onForward,
  onDelete,
}: {
  thread: ThreadRow;
  /** null = 加载中 */
  msgs: ThreadMsg[] | null;
  /** 拉取失败：空数组不能伪装成「没有往来」 */
  msgsError: boolean;
  rootName: string;
  /** 管理组回信 / 会员私信 */
  kind: "staff" | "pm";
  view: MailView;
  onRead: (thread: ThreadRow, readN: number) => void;
  /** 发送成功后刷新会话与列表 */
  onSent: () => void;
  onForward: (m: ThreadMsg) => void;
  onDelete: (id: number) => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const m = dict.messages;
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const who = thread.other_name ?? rootName;
  const fmt = (iso: string) => new Date(iso).toLocaleString(locale);
  // 底部回复 = 回最后一条对方来信；带 reply_to，后端才生成 Re(n): 与引用。
  const replyTarget = (msgs ?? []).find((x) => !x.from_me) ?? null;

  // 按这次加载的消息标记已读；成功后同步列表与角标。
  // thread 是加载时的快照，列表更新后不重复标记同一批消息。
  useEffect(() => {
    const unread = (msgs ?? []).filter((x) => !x.from_me && x.unread);
    if (unread.length === 0) return;
    api
      .post("/api/v1/messages/markread", { ids: unread.map((x) => x.id) })
      .then(() => onRead(thread, unread.length))
      .catch((e) => toastMailError(dict, e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        ...(replyTarget ? { reply_to: replyTarget.id } : {}),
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
        <p className="mail__read-sub">
          {kind === "staff" ? t.staffReplies : view === "sent" ? t.sent : t.pm}
        </p>
        <h2 className="mail__read-title">
          {/* /users/[id] 只认数字 id（用户名会 404），用 other_id 不用 who */}
          <a href={`/users/${thread.other_id}`}>{who}</a>
        </h2>
        <div className="mail__read-meta">
          <span>{t.threadCount.replace("{n}", String(thread.n))}</span>
        </div>
      </header>
      <div className="mail__read-body">
        {msgs === null && <p className="mail__note-hint">…</p>}
        {msgs !== null && !msgsError && (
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
                  {/* 转发只给对方发来的（转发自己说的话没意义）；删除两边都给
                      ——发错了要能撤掉自己那端 */}
                  {kind === "pm" && (
                    <span className="mail__tl-act">
                      {!x.from_me && (
                        <button
                          type="button"
                          className="mail__btn mail__btn--sm"
                          onClick={() => onForward(x)}
                        >
                          {t.forward}
                        </button>
                      )}
                      <button
                        type="button"
                        className="mail__btn mail__btn--sm mail__btn--danger"
                        onClick={() => onDelete(x.id)}
                      >
                        {t.delete}
                      </button>
                    </span>
                  )}
                </span>
                <div className="mail__tl-body">
                  <MarkdownRenderer source={x.body} />
                </div>
              </li>
            ))}
          </ol>
        )}
        {msgsError && (
          <button
            type="button"
            className="mail__btn mail__btn--ghost mail__btn--sm"
            onClick={onSent}
          >
            {t.loadFailed}
          </button>
        )}
      </div>
      <footer className="mail__read-footer">
        <div className="mail__note">
          <textarea
            value={body}
            aria-label={m.reply}
            placeholder={t.replyPh.replace("{name}", who)}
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
