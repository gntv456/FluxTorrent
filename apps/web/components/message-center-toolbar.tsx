"use client";

import { useI18n } from "@/i18n/client";
import type { PmBox } from "@/components/message-center-table";
import { Icon } from "@/components/icons";

/** 消息中心工具条（从 components/message-center.tsx 按域拆出）：
 *  ToolbarSwitcher 收件箱/自建文件夹/发件箱切换 + 🗂 管理 + 搜索/未读
 *  筛选 + 写信；BulkBar 全选/已读/移动/删除批量操作。
 *  状态与动作由 MessageCenter 注入。 */

/** 窄屏高度档（2026-12-15 站长拍板「手机端间距收紧 / 控件全收」）：
 *  手机档 36px（min-h-9），≥768 回到 44px。36 低于 44px 触控建议值，是站长
 *  知情后的取舍，覆盖了 2026-12-06 审计把这组控件定在 44 的结论。
 *  只用于这里**横向并排**的按钮与输入框——并排的控件没法用「点击盒外扩」
 *  保住 44 的热区（会互相重叠），所以是真把高度收到 36。
 *  「⋯」是 44×44 的方形图标钮，保持方形，不走这个档。 */
const ROW_H = "min-h-9 md:min-h-[44px]";

export function ToolbarSwitcher({
  t,
  box,
  folder,
  boxes,
  search,
  setSearch,
  onlyUnread,
  setOnlyUnread,
  onShowInbox,
  onShowFolder,
  onShowSent,
  onToggleManage,
  managing,
  onCompose,
  moreOpen,
  onToggleMore,
  bulk,
}: {
  t: ReturnType<typeof useI18n>["dict"]["messages"];
  box: "inbox" | "sent";
  folder: number | null;
  boxes: PmBox[];
  search: string;
  setSearch: (v: string) => void;
  onlyUnread: boolean;
  setOnlyUnread: (v: boolean) => void;
  onShowInbox: () => void;
  onShowFolder: (id: number) => void;
  onShowSent: () => void;
  onToggleManage: () => void;
  managing: boolean;
  onCompose: () => void;
  /** 窄屏「⋯」面板是否展开（2026-11-02：手机端把「只看未读 + 批量操作」
   *  收进这个面板，桌面端不显示该按钮）。 */
  moreOpen: boolean;
  onToggleMore: () => void;
  /** 批量操作条节点（窄屏放进「⋯」面板；桌面端由 MessageCenter 单独渲染） */
  bulk?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onShowInbox}
          aria-current={box === "inbox" ? "true" : undefined}
          className={`${ROW_H} rounded-[10px] border px-4 text-sm font-bold ${
            box === "inbox"
              ? "border-[var(--compat-orange)] bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] text-[var(--text-on-accent)] shadow-[0_5px_13px_var(--accent-shadow)]"
              : "border-[var(--compat-line)] bg-[var(--row-veil-soft)] text-ink hover:-translate-y-px hover:text-[var(--compat-orange)]"
          }`}
        >
          {t.inbox}
        </button>
        {boxes.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onShowFolder(b.id)}
            aria-current={folder === b.id ? "true" : undefined}
            className={`${ROW_H} rounded-[10px] border px-4 text-sm font-bold ${
              folder === b.id
                ? "border-[var(--compat-orange)] bg-[var(--sky-soft)] text-[var(--compat-orange-dark)]"
                : "border-[var(--compat-line)] bg-[var(--row-veil-soft)] text-ink"
            }`}
          >
            {b.name} ({b.count})
          </button>
        ))}
        <button
          type="button"
          onClick={onShowSent}
          aria-current={box === "sent" ? "true" : undefined}
          className={`${ROW_H} rounded-[10px] border px-4 text-sm font-bold ${
            box === "sent"
              ? "border-[var(--compat-orange)] bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] text-[var(--text-on-accent)]"
              : "border-[var(--compat-line)] bg-[var(--row-veil-soft)] text-ink"
          }`}
        >
          {t.sent}
        </button>
        <button
          type="button"
          onClick={onToggleManage}
          aria-pressed={managing}
          title={t.manageBoxes}
          className={`inline-flex ${ROW_H} items-center gap-1.5 rounded-[10px]
            border px-3 text-sm font-bold ${
              managing
                ? "border-[var(--compat-orange)] bg-[var(--sky-soft)] " +
                  "text-[var(--compat-orange-dark)]"
                : "border-[var(--compat-line)] bg-[var(--row-veil-soft)] " +
                  "text-ink hover:-translate-y-px " +
                  "hover:text-[var(--compat-orange)]"
            }`}
        >
          <Icon name="folder" size={16} />
          {t.manageBoxes}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {box === "inbox" && (
          <>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPh}
              className={`${ROW_H} w-40 rounded-[var(--r-sm)] border border-[var(--compat-line)] bg-[var(--compat-paper)] px-3 text-sm`}
            />
            <label className="hidden min-h-[44px] items-center gap-1 text-xs text-sub sm:flex">
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
              />
              {t.onlyUnread}
            </label>
          </>
        )}
        <button
          type="button"
          onClick={onCompose}
          className={`${ROW_H} rounded-[10px] border border-[var(--compat-orange-dark)] bg-[linear-gradient(135deg,var(--compat-fill-a),var(--compat-on-fill))] px-4 text-sm font-bold text-[var(--text-on-accent)] shadow-[var(--shadow-hover)] active:scale-[0.97]`}
        >
          {t.compose}
        </button>
        {/* 窄屏：把「只看未读 + 批量操作」收进「⋯」，别让操作条占掉第一整屏 */}
        <button
          type="button"
          onClick={onToggleMore}
          aria-expanded={moreOpen}
          title={t.moreActions}
          className={
            "inline-flex h-11 w-11 items-center justify-center " +
            "rounded-[10px] border border-[var(--compat-line)] " +
            "bg-[var(--row-veil-soft)] text-ink sm:hidden"
          }
        >
          <Icon name="more" size={18} />
        </button>
      </div>
      {moreOpen && (
        <div
          className={
            "flex w-full flex-col gap-2 rounded-[var(--r-md)] " +
            "border border-[var(--compat-line)] p-2 sm:hidden"
          }
        >
          {box === "inbox" && (
            <label
              className="flex min-h-[44px] items-center gap-2 text-xs text-sub"
            >
              <input
                type="checkbox"
                checked={onlyUnread}
                onChange={(e) => setOnlyUnread(e.target.checked)}
              />
              {t.onlyUnread}
            </label>
          )}
          {bulk}
        </div>
      )}
    </div>
  );
}

export function BulkBar({
  t,
  box,
  boxes,
  selected,
  allSelected,
  onToggleAll,
  busy,
  onMarkRead,
  onMove,
  onDelete,
}: {
  t: ReturnType<typeof useI18n>["dict"]["messages"];
  box: "inbox" | "sent";
  boxes: PmBox[];
  selected: number[];
  allSelected: boolean;
  onToggleAll: (on: boolean) => void;
  busy: boolean;
  onMarkRead: () => void;
  onMove: (folder: number | null) => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1 text-sub">
        <input
          type="checkbox"
          checked={allSelected}
          onChange={(e) => onToggleAll(e.target.checked)}
        />
        {t.selectAll}
      </label>
      {box === "inbox" && (
        <button
          type="button"
          disabled={selected.length === 0 || busy}
          onClick={onMarkRead}
          className="min-h-11 rounded-full border border-[var(--compat-line)] px-3 font-bold disabled:opacity-40"
        >
          ✓ {t.markRead}
        </button>
      )}
      {box === "inbox" && boxes.length > 0 && (
        <select
          disabled={selected.length === 0 || busy}
          onChange={(e) => {
            const v = e.target.value;
            // 占位与"移回收件箱"此前 value 都是空串，onChange 不触发 ⇒
            // 选了没反应。现在用哨兵值区分，映射回 null 走原逻辑。
            onMove(v === "__inbox" || v === "" ? null : Number(v));
            e.target.value = "";
          }}
          className="min-h-11 rounded-full border border-[var(--compat-line)] bg-[var(--compat-paper)] px-3 font-bold disabled:opacity-40"
          defaultValue=""
        >
          <option value="">{t.moveTo}</option>
          <option value="__inbox">{t.moveToInbox}</option>
          {boxes.map((b) => (
            <option key={b.id} value={b.id}>
              {t.moveToBox.replace("{name}", b.name)}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        disabled={selected.length === 0 || busy}
        onClick={onDelete}
        className="min-h-11 rounded-full border border-[var(--danger-border)] px-3 font-bold text-[var(--danger-text)] disabled:opacity-40"
      >
        🗑 {t.deleteSel}
      </button>
      <span className="text-sub">
        {t.selectedCount.replace("{n}", String(selected.length))}
      </span>
    </div>
  );
}
