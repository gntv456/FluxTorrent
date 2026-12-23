"use client";

/**
 * 信箱列表栏控件（2026-12-23 重设计）：工具钮（写消息 / 新建工单 / 全部
 * 已读 / 选择）+ 选择模式的批量条 + 员工「用户来信」子筛选文字页签
 * （待答复 / 待确认 / 已关闭）。从 mail-shell.tsx 拆出守 300 行门禁。
 */

import { Icon } from "@/components/icons";
import { useI18n } from "@/i18n/client";
import type { MailView } from "./types";
import type { InboxFilter } from "./use-mail-state";

/** 列表栏工具钮：写消息 / 新建工单 / 全部已读（私信类有未读时）/ 选择 */
export function Toolbar({
  view,
  unreadN,
  busy,
  canSelect,
  selectMode,
  onCompose,
  onMarkAll,
  onNewTicket,
  onToggleSelect,
}: {
  view: string;
  unreadN: number;
  busy: boolean;
  canSelect: boolean;
  selectMode: boolean;
  onCompose: () => void;
  onMarkAll: () => void;
  onNewTicket: () => void;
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
      {unreadN > 0 && (
        <button
          type="button"
          className="mail__iconbtn"
          aria-label={t.markAllRead}
          title={t.markAllRead}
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
