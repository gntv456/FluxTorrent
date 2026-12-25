"use client";

/**
 * 信箱列表栏（2026-12-23 重设计）：标题 + 计数 + 工具钮 + 搜索 + 行。
 *
 * 列表只认 ListRow（rows.ts 摊平后的统一行型），不关心数据来自私信、
 * 工单还是员工队列。行内徽标文案在这里查字典——rows.ts 只给语义枚举。
 * 状态徽标与「追问 N」是两枚独立徽标：一张单可以既「待确认」又「追问 3」。
 */

import { timeAgo } from "@/lib/time-ago";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { useI18n } from "@/i18n/client";
import { dateLocale, type Locale } from "@/i18n/config";
import { SkeletonRows } from "@/components/ui/skeleton";
import type { BadgeKind, ListRow, MailView } from "./types";
import { viewLabel } from "./mail-sidebar";

/** 时间列：今天只显时分，更早显月日（HIG mail 列表口径） */
export function rowTime(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString(dateLocale(locale), {
        hour: "2-digit",
        minute: "2-digit",
      })
    : d.toLocaleDateString(dateLocale(locale), {
        month: "numeric",
        day: "numeric",
      });
}

/** 徽标语义 → 字典文案 */
export function badgeText(
  kind: BadgeKind,
  t: {
    statusNew: string;
    statusProgress: string;
    statusAnswered: string;
    closed: string;
    threadNeedsReply: string;
    threadSent: string;
    threadReceived: string;
  },
): string {
  if (kind === "wait") return t.statusNew;
  if (kind === "progress") return t.statusProgress;
  if (kind === "done") return t.statusAnswered;
  if (kind === "reply") return t.threadNeedsReply;
  if (kind === "sent") return t.threadSent;
  if (kind === "received") return t.threadReceived;
  return t.closed;
}

/** 只有私信/通知有服务端搜索（工单/队列是单页，不搜） */
function isSearchable(view: MailView): boolean {
  return view === "pm" || view === "notices";
}

export function MailList({
  view,
  rows,
  countLabel,
  loading,
  error,
  search,
  onSearch,
  selectedId,
  onSelect,
  onRetry,
  actions,
  tabs,
  selectMode = false,
  selectedIds,
  onToggleSelect,
  bulkBar,
  emptyText,
  emptyAction,
  notice,
}: {
  view: MailView;
  rows: ListRow[] | null;
  /** 标题旁的带单位计数（样图「5 待答复」「1 待确认」「3 未读」） */
  countLabel: string | null;
  loading: boolean;
  error: string | null;
  search: string;
  onSearch: (q: string) => void;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onRetry: () => void;
  /** 工具钮插槽（全部已读 / 选择 / 写消息） */
  actions?: ReactNode;
  /** 工具条下的文字页签（员工「用户来信」的子筛选） */
  tabs?: ReactNode;
  /** 选择模式：行首出现勾选框、点行 = 勾选；批量条只在此时出现 */
  selectMode?: boolean;
  selectedIds?: number[];
  onToggleSelect?: (id: number) => void;
  bulkBar?: ReactNode;
  emptyText: string;
  emptyAction?: ReactNode;
  notice?: string | null;
}) {
  const { dict, locale } = useI18n();
  const t = dict.mail;
  const [draft, setDraft] = useState(search);
  const lastEmitted = useRef(search);
  const lastView = useRef(view);
  const lastSearch = useRef(search);
  // 外部导航（切视图/清搜索）同步输入框；自身防抖回写不重置光标
  useEffect(() => {
    const viewChanged = lastView.current !== view;
    const searchChanged = lastSearch.current !== search;
    lastView.current = view;
    lastSearch.current = search;
    if (viewChanged || (searchChanged && search !== lastEmitted.current)) {
      lastEmitted.current = search;
      setDraft(search);
    }
  }, [view, search]);
  // 草稿稳定 350ms 才提交；视图切换会重置 draft，旧定时器随之 cleanup。
  useEffect(() => {
    if (draft === lastEmitted.current) return;
    const id = window.setTimeout(() => {
      lastEmitted.current = draft;
      onSearch(draft);
    }, 350);
    return () => window.clearTimeout(id);
  }, [draft, onSearch]);

  return (
    <div className="mail__list">
      <div className="mail__toolbar">
        <h2 className="mail__toolbar-title">
          {viewLabel(t, view)}
          {countLabel && (
            <span className="mail__toolbar-n">{countLabel}</span>
          )}
        </h2>
        {actions}
      </div>
      {notice && (
        <p className="mail__legacy-hint" role="status">{notice}</p>
      )}
      {tabs}
      {selectMode && bulkBar}
      {isSearchable(view) && (
        <div className="mail__search-wrap">
          <span className="mail__search-icon">
            <Icon name="search" size={16} />
          </span>
          <input
            type="search"
            className="mail__search"
            placeholder={t.searchPh}
            aria-label={t.searchPh}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
      )}
      {loading && (
        <div className="mail__rows">
          <SkeletonRows rows={7} height={64} />
        </div>
      )}
      {error && (
        <div className="mail__empty">
          <Icon name="warning" size={28} />
          <p>{t.loadFailed}</p>
          <button type="button" className="mail__btn" onClick={onRetry}>
            {dict.common.retry}
          </button>
        </div>
      )}
      {!loading && !error && rows && rows.length === 0 && (
        <div className="mail__empty">
          <Icon name={view === "tickets" ? "help" : "mail"} size={28} />
          <p>{emptyText}</p>
          {emptyAction}
        </div>
      )}
      {!loading && !error && rows && rows.length > 0 && (
        <ul className="mail__rows">
          {rows.map((r) => (
            <MailRowItem
              key={r.id}
              row={r}
              current={r.id === selectedId}
              locale={locale}
              onSelect={onSelect}
              selectMode={selectMode}
              checked={!!selectedIds?.includes(r.id)}
              onToggle={onToggleSelect}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function MailRowItem({
  row,
  current,
  locale,
  onSelect,
  selectMode,
  checked,
  onToggle,
}: {
  row: ListRow;
  current: boolean;
  locale: Locale;
  onSelect: (id: number) => void;
  selectMode: boolean;
  checked: boolean;
  onToggle?: (id: number) => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const noteText = row.noteN
    ? t.noteBadge.replace("{n}", String(row.noteN))
    : "";
  const readLabel = row.readState === "unread"
    ? dict.messages.unreadTag : dict.messages.readTag;
  // 员工等待徽标显示时长（从追问时间起算）；其余状态用四态文案
  const waitLabel =
    row.badge?.kind === "wait" && row.waitSince
      ? t.waitFor.replace("{t}", timeAgo(row.waitSince, dict.common))
      : null;
  return (
    <li>
      <button
        type="button"
        className="mail__row"
        data-unread={row.unread ? "true" : undefined}
        data-note-pending={row.notePending ? "true" : undefined}
        aria-current={!selectMode && current ? "true" : undefined}
        aria-pressed={selectMode ? checked : undefined}
        onClick={() => (selectMode ? onToggle?.(row.id) : onSelect(row.id))}
      >
        <span className="mail__row-top">
          {selectMode && (
            <span className="mail__check" aria-hidden="true">
              {checked ? "✓" : ""}
            </span>
          )}
          <span className="mail__row-title">{row.title}</span>
          {row.subtitle && (
            <span className="mail__row-sub">{row.subtitle}</span>
          )}
          {row.badge && (
            <span
              className={`mail__badge mail__badge--${row.badge.tone}`}
            >
              {waitLabel ?? badgeText(row.badge.kind, t)}
            </span>
          )}
          {row.readState && (
            <span
              className="mail__badge mail__badge--state"
              data-read-state={row.readState}
            >
              {row.badge?.kind === "sent" && `${t.threadReceived} · `}
              {readLabel}
            </span>
          )}
          {noteText && (
            <span
              className="mail__badge mail__badge--note"
              data-pending={row.notePending ? "1" : undefined}
            >
              {noteText}
            </span>
          )}
          <time className="mail__row-time" dateTime={row.time}>
            {rowTime(row.time, locale)}
          </time>
        </span>
        <span className="mail__row-snippet">
          {row.noteBody && (
            <b className="mail__row-note">{t.notePrefix}</b>
          )}
          {row.snippet}
        </span>
      </button>
    </li>
  );
}
