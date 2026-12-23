"use client";

import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { noticeText } from "@/components/message-center-notice";
import dynamic from "next/dynamic";

// W-33 代码分割：markdown-lite 渲染器（含视频内嵌客户端件）只在
// 展开消息正文时才需要，延迟加载 + 行内骨架。
const MarkdownRenderer = dynamic(
  () => import("@/components/forum-markdown").then((m) => m.MarkdownRenderer),
  { loading: () => <span className="text-xs text-sub">…</span> },
);

/** 未读行底色（2026-12-23 站长反馈「已读没读看不出来」：此前只差主题
 *  加粗 + 一个 emoji，扫列表时几乎分辨不出；整行铺浅底一眼可见）。
 *  ⚠ 必须用浅底令牌 --sky-soft：--accent-surface 在 brand 主题是深藏青实底
 *  （按钮用的），铺满整行后发件人/时间列的深色字压上去只有 1.1:1。 */
const UNREAD_ROW_CLS = "bg-[var(--sky-soft)]";

/** 消息中心共享契约（从 components/message-center.tsx 按域拆出） */

export interface MessageRow {
  id: number;
  counterpart: string | null;
  subject: string;
  body: string;
  read_at: string | null;
  created_at: string;
  unread?: boolean | null;
  folder?: number | null;
  /** 系统通知（sender_id IS NULL，0123 视觉区分用）：🔔 徽标 + 禁用回复/转发 */
  is_system?: boolean | null;
  /** 文案键 + 参数（0288 / P1-9）：命中本站字典时按键现取译文渲染 */
  kind?: string | null;
  params?: Record<string, unknown> | null;
}

export interface PmBox {
  id: number;
  name: string;
  count: number;
}

/** 表单输入统一样式（写信/搜索共用的 44px 触控规格） */
export const inputCls =
  "min-h-[44px] w-full rounded-[var(--r-sm)] border border-[var(--compat-line)] bg-[var(--compat-paper)] px-3 text-sm text-ink outline-none focus:border-[var(--compat-orange)]";

/** 消息列表表格（从 components/message-center.tsx 按域拆出）：
 *  收/发件视图行渲染——未读高亮、系统通知 🔔、展开详情（markdown 渲染 +
 *  回复/转发按钮）、全选与单选。数据与动作回调由 MessageCenter 注入。 */
export function MessageTable({
  box,
  rows,
  selected,
  onToggle,
  openId,
  onOpen,
  onReply,
  onForward,
}: {
  box: "inbox" | "sent";
  rows: MessageRow[];
  selected: number[];
  onToggle: (id: number, on: boolean) => void;
  openId: number | null;
  onOpen: (m: MessageRow) => void;
  onReply: (m: MessageRow) => void;
  onForward: (m: MessageRow) => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.messages;
  // 0288 / P1-9：系统通知带 kind 时按键现取译文 + 插值（切语言翻得动）；
  // 命中不到键（老消息、未知 kind）就回落后端存的成品文本。
  // 取词逻辑与手机卡片共用（message-center-notice.ts），别各写一份。
  return (
    <table className="nexus-table">
      <thead>
        <tr>
          <th className="hidden w-10 sm:table-cell">
            <span className="sr-only">{t.selectAll}</span>
          </th>
          <th className="hidden w-20 sm:table-cell">{t.readCol}</th>
          <th>{t.subject}</th>
          <th className="hidden sm:table-cell">
            {box === "inbox" ? t.fromCol : t.toCol}
          </th>
          <th className="hidden w-44 md:table-cell">{t.timeCol}</th>
          <th className="hidden w-16 text-right sm:table-cell">
            {t.actionCol}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const cp = m.counterpart ?? t.systemSender;
          const time = new Date(m.created_at).toLocaleString(
            dateLocale(locale),
          );
          const unread = box === "inbox" && (m.unread ?? !m.read_at);
          const status =
            box === "inbox" ? (unread ? t.unreadTag : t.readTag) : t.sentTag;
          return (
            <tr key={m.id} className={unread ? UNREAD_ROW_CLS : ""}>
              <td className="hidden sm:table-cell">
                {/* 可达名用消息主题：62 个行选择框此前全部无可达名
                    （axe label 规则 critical），读屏无法区分选中谁 */}
                <input
                  type="checkbox"
                  aria-label={m.subject || `${m.id}`}
                  checked={selected.includes(m.id)}
                  onChange={(e) => onToggle(m.id, e.target.checked)}
                />
              </td>
              <td className="hidden sm:table-cell">
                <span aria-hidden className="mr-1">
                  {box === "sent"
                    ? "📤"
                    : m.is_system
                      ? "🔔"
                      : unread
                        ? "📬"
                        : "📭"}
                </span>
                <span
                  className={`whitespace-nowrap text-[0.75rem] ${unread ? "font-bold text-[var(--compat-orange-dark)]" : "text-sub"}`}
                >
                  {status}
                </span>
              </td>
              <td className="min-w-0">
                <button
                  type="button"
                  onClick={() => onOpen(m)}
                  className={`block max-w-full truncate text-left ${unread ? "font-bold text-[var(--compat-orange-dark)]" : "text-ink"}`}
                >
                  {box === "inbox" && m.is_system && (
                    <span aria-hidden className="mr-1" title={t.systemSender}>
                      🔔
                    </span>
                  )}
                  {noticeText(t, m, "s", m.subject)}
                </button>
                {openId === m.id && (
                  <div className="mt-2 rounded-[var(--r-sm)] border border-dashed border-[var(--compat-line)] bg-[var(--compat-cream)] p-2">
                    <div className="text-sm">
                      <MarkdownRenderer
                    source={noticeText(t, m, "b", m.body)}
                  />
                    </div>
                    <p className="mt-1 text-[0.75rem] text-sub md:hidden">
                      {cp} · {time}
                    </p>
                    {/* 系统通知没有对端用户，回复/转发无意义（0123 视觉区分的一部分） */}
                    {!m.is_system && box === "inbox" && (
                      <div className="mt-2 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onReply(m)}
                          className="min-h-11 rounded-full border border-[var(--compat-orange-dark)] px-3 text-xs font-bold text-[var(--compat-orange-dark)] hover:bg-[var(--accent-surface)]\n                          hover:text-[var(--text-on-accent)]"
                        >
                          ↩ {t.reply}
                        </button>
                        <button
                          type="button"
                          onClick={() => onForward(m)}
                          className="min-h-11 rounded-full border border-[var(--compat-line)] px-3 text-xs font-bold text-sub hover:text-ink"
                        >
                          ↪ {t.forward}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </td>
              {/* 文字位走品牌色文字令牌：--sky（text-sky）在淡彩档是「白底 4.6」的主色，
                  压斑马纹染色行底只有 3.4；--tone-brand 是「白底 7.6」的文字位 */}
              <td className="hidden text-[var(--tone-brand)] sm:table-cell">
                {cp}
              </td>
              <td className="hidden text-[0.75rem] text-sub md:table-cell">
                {time}
              </td>
              <td className="hidden text-right sm:table-cell">
                {" "}
                <button
                  type="button"
                  onClick={() => onOpen(m)}
                  className="text-xs font-bold text-[var(--tone-brand)] hover:text-[var(--sky-text)]"
                >
                  {openId === m.id ? t.backToList : t.view}
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
