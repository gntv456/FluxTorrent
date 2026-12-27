"use client";

/**
 * 信箱列表栏控件（2026-12-23 重设计）：工具钮（写消息 / 新建工单 / 全部
 * 已读 / 选择）+ 选择模式的批量条 + 员工「用户来信」子筛选文字页签
 * （待答复 / 待确认 / 已关闭）。从 mail-shell.tsx 拆出守 300 行门禁。
 */

import { Icon } from "@/components/icons";
import { useI18n } from "@/i18n/client";
import type { MailView } from "./types";
import type { InboxFilter } from "./mail-state-types";

/** 列表栏工具钮：写消息 / 举报 / 新建工单 / 全部已读（私信类有未读时）/ 选择 */
export function Toolbar({
  view,
  unreadN,
  markAllLabel,
  busy,
  canSelect,
  selectMode,
  onCompose,
  onMarkAll,
  onNewTicket,
  onReport,
  onToggleSelect,
}: {
  view: string;
  unreadN: number;
  markAllLabel: string;
  busy: boolean;
  canSelect: boolean;
  selectMode: boolean;
  onCompose: () => void;
  onMarkAll: () => void;
  onNewTicket: () => void;
  /** 举报（IA v2.6：提交入口从 /reports 收进信箱） */
  onReport: () => void;
  onToggleSelect: () => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const ticket = view === "tickets";
  return (
    <>
      <button
        type="button"
        className="mail__iconbtn"
        aria-label={ticket ? t.newTicket : t.compose}
        title={ticket ? t.newTicket : t.compose}
        onClick={ticket ? onNewTicket : onCompose}
      >
        <Icon name="edit" size={18} />
      </button>
      <button
        type="button"
        className="mail__iconbtn"
        aria-label={t.report}
        title={t.report}
        onClick={onReport}
      >
        {/* 旗帜：icon-paths.tsx 是存量超限件（676 行 > 上限 300，只许瘦
            不许胖），不为一个图标往里加；与 user-tools 的内联旗帜同路径 */}
        <svg
          viewBox="0 0 24 24"
          width={18}
          height={18}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 21V4" />
          <path d="M5 4c3-1.5 6 1.5 9.5.5C16.5 4 18 3.5 19 4v8.5" />
          <path d="M19 12.5c-1 .5-2.5 1-4.5 1.5" />
          <path d="M14.5 14C11 15 8 12 5 13.5" />
        </svg>
      </button>
      {unreadN > 0 && (
        <button
          type="button"
          className="mail__iconbtn"
          aria-label={markAllLabel}
          title={markAllLabel}
          disabled={busy}
          onClick={onMarkAll}
        >
          <Icon name="checkCircle" size={18} />
        </button>
      )}
      {canSelect && (
        <button
          type="button"
          className="mail__btn mail__btn--ghost mail__btn--sm"
          aria-pressed={selectMode}
          onClick={onToggleSelect}
        >
          {selectMode ? t.cancelSelect : t.select}
        </button>
      )}
    </>
  );
}

/** 选择模式的批量条：只在选择模式出现（设计样图 d2）。
 *  「取消选择」在工具条的选择钮上（已切换成取消选择），这里不再放第二枚。 */
export function MailBulkBar({
  view,
  selectedN,
  allSelected,
  busy,
  boxes,
  onSelectAll,
  onMarkRead,
  onMove,
  onDelete,
  onArchive,
}: {
  view: MailView;
  selectedN: number;
  allSelected: boolean;
  busy: boolean;
  boxes: { id: number; name: string }[];
  onSelectAll: () => void;
  onMarkRead: () => void;
  onMove: (folder: number | null) => void;
  onDelete: () => void;
  onArchive: () => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const pm = view === "pm" || view === "notices" || view === "sent";
  const empty = selectedN === 0;
  return (
    <div className="mail__bulk">
      <span className="mail__bulk-n">
        {t.selected.replace("{n}", String(selectedN))}
      </span>
      <button
        type="button"
        className="mail__btn mail__btn--ghost mail__btn--sm"
        onClick={onSelectAll}
      >
        {allSelected ? t.unselectAll : dict.messages.selectAll}
      </button>
      {pm && (
        <>
          <button
            type="button"
            className="mail__btn mail__btn--sm"
            disabled={busy || empty}
            onClick={onMarkRead}
          >
            {t.markRead}
          </button>
          <select
            className="mail__sel"
            aria-label={t.moveTo}
            value=""
            disabled={busy || empty}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "inbox") onMove(null);
              else if (v) onMove(Number(v));
            }}
          >
            <option value="">{t.moveTo}…</option>
            <option value="inbox">{t.moveNone}</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="mail__btn mail__btn--sm mail__btn--danger"
            disabled={busy || empty}
            onClick={onDelete}
          >
            {t.delete}
          </button>
        </>
      )}
      {view === "inbox" && (
        <>
          <button
            type="button"
            className="mail__btn mail__btn--sm"
            disabled={busy || empty}
            onClick={onMarkRead}
          >
            {dict.staffbox.mark}
          </button>
          <button
            type="button"
            className="mail__btn mail__btn--sm mail__btn--danger"
            disabled={busy || empty}
            onClick={onDelete}
          >
            {t.delete}
          </button>
        </>
      )}
      {view === "alerts" && (
        <button
          type="button"
          className="mail__btn mail__btn--sm"
          disabled={busy || empty}
          onClick={onArchive}
        >
          {t.archive}
        </button>
      )}
    </div>
  );
}

/** 员工「用户来信」子筛选：列表栏顶部一行文字页签（待答复/待确认/已关闭） */
export function InboxTabs({
  value,
  onChange,
}: {
  value: InboxFilter;
  onChange: (f: InboxFilter) => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  const tab = (f: InboxFilter, label: string) => (
    <button
      key={f}
      type="button"
      className="mail__tab"
      aria-pressed={value === f}
      onClick={() => onChange(f)}
    >
      {label}
    </button>
  );
  return (
    <div className="mail__tabs" role="group">
      {tab("open", t.tabOpen)}
      {tab("2", t.statusAnswered)}
      {tab("3", t.closed)}
    </div>
  );
}

/** 「我的工单」空态的下一步动作（空态要给出口，不只一句话） */
export function NewTicketAction({ onClick }: { onClick: () => void }) {
  const { dict } = useI18n();
  return (
    <button
      type="button"
      className="mail__btn mail__btn--pri"
      onClick={onClick}
    >
      {dict.mail.emptyTicketsAction}
    </button>
  );
}
