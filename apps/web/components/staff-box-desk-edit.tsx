"use client";

import { useState } from "react";
import type { TicketDict } from "@/components/staff-box-shared";

/** 用户来信·行内「更新」表单（IA v2.3 合并页签，从 staff-box-tickets 搬来）：
 *  优先级 / 状态 / 指派任意子集更新。数据与动作由 StaffBox 注入。 */

export interface TicketForm {
  priority: string;
  ticket_status: string;
  assign: string;
}

const EDIT_PANEL =
  "brand-panel sticky left-0 mt-2 flex w-full flex-col gap-2 p-3 " +
  "max-w-[calc(100vw-3.5rem)]";
const CLOSE_BTN =
  "min-h-11 rounded-full border border-line px-3 text-xs font-bold " +
  "disabled:opacity-50";

export const EMPTY_FORM: TicketForm = {
  priority: "",
  ticket_status: "",
  assign: "",
};

export function TicketEditForm({
  tk,
  id,
  form,
  setForm,
  busy,
  onUpdate,
  onClose,
}: {
  tk: TicketDict;
  id: number;
  form: TicketForm;
  setForm: (f: TicketForm) => void;
  busy: boolean;
  onUpdate: (id: number) => void;
  onClose: () => void;
}) {
  const sel =
    "min-h-11 rounded-[var(--r-sm)] border border-line bg-[var(--cloud)] " +
    "px-2";
  const label = "flex flex-col gap-1 text-xs";
  return (
    <div className={EDIT_PANEL}>
      <p className="text-xs font-bold text-sub">
        #{id} · {tk.updateBtn}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className={label}>
          {tk.priority}
          <select
            value={form.priority}
            onChange={(e) =>
              setForm({ ...form, priority: e.target.value })
            }
            className={sel}
          >
            <option value="">—</option>
            {tk.priorityNames.map((p, i) => (
              <option key={i} value={String(i)}>
                {i} {p}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {tk.statusLabel}
          <select
            value={form.ticket_status}
            onChange={(e) =>
              setForm({ ...form, ticket_status: e.target.value })
            }
            className={sel}
          >
            <option value="">—</option>
            <option value="1">{tk.setProgress}</option>
            <option value="2">{tk.setAnswered}</option>
            <option value="3">{tk.closeBtn}</option>
          </select>
        </label>
        <label className={label}>
          {tk.assignedTo}
          <input
            type="text"
            value={form.assign}
            onChange={(e) => setForm({ ...form, assign: e.target.value })}
            placeholder={tk.assignPh}
            className={`${sel} w-48`}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => onUpdate(id)}
          className="brand-button min-h-11 text-xs disabled:opacity-50"
        >
          {tk.updateBtn}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className={CLOSE_BTN}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

/** 「更新」表单的本地编辑态（当前展开行 + 表单值）。
 *  展开时把当前指派人预填进输入框：值班员能看到「现在指派给谁」，
 *  不动它就不会发 assign（见 staff-box-ticket-hook 的未改不发）。 */
export function useTicketEdit() {
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<TicketForm>(EMPTY_FORM);
  const [editAssignee, setEditAssignee] = useState<string | null>(null);
  function toggle(id: number, assignee: string | null) {
    setEditId((cur) => {
      const next = cur === id ? null : id;
      setForm(
        next === null
          ? EMPTY_FORM
          : { ...EMPTY_FORM, assign: assignee ?? "" },
      );
      setEditAssignee(next === null ? null : assignee);
      return next;
    });
  }
  function close() {
    setEditId(null);
    setForm(EMPTY_FORM);
    setEditAssignee(null);
  }
  return { editId, form, setForm, toggle, close, editAssignee };
}
