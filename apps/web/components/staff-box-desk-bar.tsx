"use client";

import { useI18n } from "@/i18n/client";
import type { DeskFilter } from "@/lib/staffbox-view";
import { PmList, PmReplyForm } from "@/components/staff-box-pm";
import type { MessageRow } from "@/components/staff-box-shared";
import type { useStaffPm } from "@/components/staff-box-pm-hook";

/** 用户来信·子筛选 chips、批量操作条、pm 视图壳（IA v2.3 从 staff-box.tsx
 *  拆出守 300 行门禁）。子筛选三态：待答复（新+处理中）/ 待确认 /
 *  已关闭——状态词复用工单字典，与用户侧「我的工单」一字不差。
 *  数据与动作由 StaffBox 注入。 */

type Dict = ReturnType<typeof useI18n>["dict"];

/** 子筛选文案：待答复用 staffbox.pending（= badges.staffbox 的口径名），
 *  待确认/已关闭复用工单四态词。 */
function deskFilterLabel(k: DeskFilter, dict: Dict): string {
  if (k === "open") return dict.staffbox.pending;
  return k === "2" ? dict.ticket.stAnswered : dict.ticket.stClosed;
}

const CHIP =
  "min-h-11 rounded-full px-3 text-xs font-bold " +
  "data-[on=true]:text-[var(--compat-orange-dark)] " +
  "data-[on=true]:underline text-sub";

export function DeskFilterChips({
  filter,
  onPick,
}: {
  filter: DeskFilter;
  onPick: (f: DeskFilter) => void;
}) {
  const { dict } = useI18n();
  return (
    <span className="flex items-center gap-1">
      {(["open", "2", "3"] as const).map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => onPick(k)}
          aria-current={filter === k ? "true" : undefined}
          data-filter={k}
          data-on={filter === k ? "true" : undefined}
          className={CHIP}
        >
          {deskFilterLabel(k, dict)}
        </button>
      ))}
    </span>
  );
}

const BULK =
  "min-h-11 rounded-full border px-3 font-bold disabled:opacity-40";

export function DeskBulkBar({
  selCount,
  busy,
  onBulk,
}: {
  selCount: number;
  busy: boolean;
  onBulk: (a: "mark" | "delete") => void;
}) {
  const { dict } = useI18n();
  const t = dict.staffbox;
  return (
    <div className="flex gap-2 text-xs">
      <button
        type="button"
        disabled={selCount === 0 || busy}
        onClick={() => onBulk("mark")}
        className={`${BULK} border-[var(--compat-line)]`}
      >
        ✓ {t.mark}
      </button>
      <button
        type="button"
        disabled={selCount === 0 || busy}
        onClick={() => onBulk("delete")}
        className={`${BULK} border-[var(--danger-border)] ` +
          `text-[var(--danger-text)]`}
      >
        🗑 {t.del}
      </button>
    </div>
  );
}

/** pm 视图渲染壳（列表 + 回复表单），把 hook 状态映射到 PmList /
 *  PmReplyForm。 */
export function PmView({
  pm,
  emptyLabel,
  sentOk,
}: {
  pm: ReturnType<typeof useStaffPm>;
  emptyLabel: string;
  sentOk: string;
}) {
  if (pm.err) return <p className="funbox__empty">{pm.err}</p>;
  if (pm.rows === null) return <p className="funbox__empty">…</p>;
  if (pm.rows.length === 0) {
    return <p className="funbox__empty">{emptyLabel}</p>;
  }
  return (
    <>
      <PmList
        rows={pm.rows}
        openId={pm.openId}
        onToggleOpen={(id) => pm.setOpenId(pm.openId === id ? null : id)}
        onReply={(m: MessageRow) => {
          pm.setReplyTo(m);
          pm.setReplyBody("");
        }}
      />
      {pm.replyTo && (
        <PmReplyForm
          replyTo={pm.replyTo}
          replyBody={pm.replyBody}
          setReplyBody={pm.setReplyBody}
          busy={pm.busy}
          onSubmit={() => void pm.sendReply(sentOk)}
          onClose={() => pm.setReplyTo(null)}
        />
      )}
    </>
  );
}
