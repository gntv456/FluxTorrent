"use client";

/**
 * 私信 / 通知 / 已发送 的阅读窗格（2026-12-23 重设计）。
 *
 * 纯展示：头（发件人 · 时间）+ 正文（markdown）+ 动作条。置已读 / 回复 /
 * 转发 / 删除全部由父层注入——窗格不持状态，切信只换 props。
 * 系统通知没有对端用户：不给回复/转发。
 */

import dynamic from "next/dynamic";
import { dateLocale } from "@/i18n/config";
import { useI18n } from "@/i18n/client";
import type { TextOf } from "./rows";
import type { MailView, PmRow } from "./types";

// 正文按需加载（与旧消息中心同口径：markdown 渲染器只在读信时才要）
const MarkdownRenderer = dynamic(
  () => import("@/components/forum-markdown").then((m) => m.MarkdownRenderer),
  { loading: () => <span className="mail__read-sub">…</span> },
);

export function PmRead({
  row,
  view,
  systemTitle,
  textOf,
  onReply,
  onForward,
  onDelete,
}: {
  row: PmRow;
  view: MailView;
  systemTitle: string;
  /** 系统通知按 kind 现取译文 */
  textOf: TextOf;
  onReply: (m: PmRow) => void;
  onForward: (m: PmRow) => void;
  onDelete: (id: number) => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const isSystem = !!row.is_system;
  // 「管理组回信」是收到的员工私信，动作与收件箱一致
  const isSent = view === "sent";
  const who = row.counterpart ?? systemTitle;
  const canAct = !isSystem;
  const title = textOf(row, "s") || who;

  return (
    <>
      <header className="mail__read-head">
        <p className="mail__read-sub">
          {view === "notices"
            ? t.notices
            : view === "replies"
              ? t.staffReplies
              : t.pm}
        </p>
        <h2 className="mail__read-title">{title}</h2>
        <div className="mail__read-meta">
          <span>
            {isSent ? t.to : t.from}:{" "}
            {isSystem || !row.counterpart ? (
              who
            ) : !isSent && row.sender_id ? (
              <a href={`/users/${row.sender_id}`}>
                {row.counterpart}
              </a>
            ) : (
              row.counterpart
            )}
          </span>
          <time dateTime={row.created_at}>
            {new Date(row.created_at).toLocaleString(dateLocale(locale))}
          </time>
          {canAct && (
            <span className="mail__read-actions">
              {!isSent && (
                <button
                  type="button"
                  className="mail__btn"
                  onClick={() => onReply(row)}
                >
                  {t.reply}
                </button>
              )}
              <button
                type="button"
                className="mail__btn"
                onClick={() => onForward(row)}
              >
                {t.forward}
              </button>
              <button
                type="button"
                className="mail__btn mail__btn--danger"
                onClick={() => onDelete(row.id)}
              >
                {t.delete}
              </button>
            </span>
          )}
        </div>
      </header>
      <div className="mail__read-body">
        <MarkdownRenderer source={textOf(row, "b")} />
      </div>
      {isSystem && (
        <footer className="mail__read-footer">
          <p className="mail__note-hint">{t.systemNoticeHint}</p>
        </footer>
      )}
    </>
  );
}
