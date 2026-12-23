"use client";

import { Fragment } from "react";

import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { timeAgo } from "@/lib/time-ago";
import {
  ticketStatusLabel,
  type StaffMsg,
} from "@/components/staff-box-shared";
import { Badge } from "@/components/ui/badge";
import {
  TicketEditForm,
  type TicketForm,
} from "@/components/staff-box-desk-edit";

/** 用户来信表格（IA v2.3 合并页签；从 staff-box.tsx 按域拆出）。
 *  此前「咨询工作台」只能答复、「工单」只能改状态/指派，同一批行要切
 *  两个页签。现在一张表：主题展开 + 答复输入（待答复态）+ 状态徽标 +
 *  等待时长 + 指派/优先级 + 行内「更新」（编辑行紧跟在数据行下方）。
 *  数据与动作由 StaffBox 注入。 */
export function DeskTable({
  deskRows,
  deskSel,
  onToggle,
  answeringId,
  answerText,
  setAnsweringId,
  setAnswerText,
  busy,
  onSendAnswer,
  editId,
  editForm,
  setEditForm,
  editBusy,
  onEditToggle,
  onUpdate,
  onEditClose,
}: {
  deskRows: StaffMsg[] | null;
  deskSel: number[];
  onToggle: (id: number, on: boolean) => void;
  answeringId: number | null;
  answerText: string;
  setAnsweringId: (id: number) => void;
  setAnswerText: (v: string) => void;
  busy: boolean;
  onSendAnswer: (id: number) => void;
  editId: number | null;
  editForm: TicketForm;
  setEditForm: (f: TicketForm) => void;
  editBusy: boolean;
  onEditToggle: (id: number, assignee: string | null) => void;
  onUpdate: (id: number) => void;
  onEditClose: () => void;
}) {
  const { dict, locale } = useI18n();
  const t = dict.staffbox;
  const tk = dict.ticket;
  return (
    /* M6.5：管理台工单表补 M1 同款横滚包裹（全站最后一张裸 nexus-table） */
    <div className="brand-wide-table-scroll">
      <table className="nexus-table">
        <thead>
          <tr>
            <th className="w-10" />
            <th>{dict.messages.subject}</th>
            <th className="w-32">{t.from}</th>
            <th className="w-24">{tk.statusLabel}</th>
            <th className="hidden w-28 md:table-cell">{tk.assignedTo}</th>
            <th className="hidden w-20 md:table-cell">{tk.priority}</th>
            <th className="hidden w-28 md:table-cell">{t.waiting}</th>
            <th className="hidden w-24 md:table-cell" />
          </tr>
        </thead>
        <tbody>
          {(deskRows ?? []).map((m) => (
            <Fragment key={m.id}>
              <tr>
                {/* label 包住复选框：手机上本体只有 13×13，把整格变成可点区
                    （手机版审计 2026-12-06；样式见 ui.css 的 td > label.pick） */}
                <td>
                  <label className="pick">
                    <input
                      type="checkbox"
                      checked={deskSel.includes(m.id)}
                      onChange={(e) => onToggle(m.id, e.target.checked)}
                    />
                  </label>
                </td>
                <td>
                  <details>
                    <summary className="cursor-pointer font-bold">
                      {m.subject}
                    </summary>
                    <p className={BODY_BOX}>
                      {m.body}
                    </p>
                    {m.answer && (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-sub">
                        ↩ {m.answer}
                        {m.answered_by && (
                          <span className="ml-1 text-xs">
                            ({t.answeredBy}: {m.answered_by})
                          </span>
                        )}
                      </p>
                    )}
                    {m.ticket_status <= 1 && (
                      <div className="mt-2 flex flex-col gap-2">
                        <textarea
                          rows={3}
                          value={answeringId === m.id ? answerText : ""}
                          onChange={(e) => {
                            setAnsweringId(m.id);
                            setAnswerText(e.target.value);
                          }}
                          placeholder={t.answerPh}
                          className={ANSWER_TA}
                        />
                        <button
                          type="button"
                          disabled={
                            busy || (answeringId === m.id && !answerText.trim())
                          }
                          onClick={() => onSendAnswer(m.id)}
                          className={SEND_BTN}
                        >
                          {t.sendBtn}
                        </button>
                      </div>
                    )}
                    {/* 窄屏：表格右侧的操作列会被横滚区裁掉，操作钮
                        放进展开区（2026-12-23 本地 390 量到两行「更新工单」
                        都在可视区外）；桌面走表格列，这个不显示 */}
                    <button
                      type="button"
                      onClick={() => onEditToggle(m.id, m.assigned_to)}
                      aria-expanded={editId === m.id}
                      data-edit="inline"
                      className={`${EDIT_BTN} mt-2 w-fit md:hidden`}
                    >
                      {tk.updateBtn}
                    </button>
                  </details>
                </td>
                <td className={SENDER_CELL}>{m.username ?? "—"}</td>
                <td>
                  <Badge tone={statusTone(m.ticket_status)}>
                    {ticketStatusLabel(tk, m.ticket_status)}
                  </Badge>
                </td>
                <td className="hidden whitespace-nowrap text-sub md:table-cell">
                  {m.assigned_to ?? (
                    <span className="text-[var(--text-faint)]">
                      {tk.unassigned}
                    </span>
                  )}
                </td>
                <td className="hidden whitespace-nowrap md:table-cell">
                  {/* 优先级 0 =「低」是合法档位，不是「未设置」——此前
                      写成 priority > 0 才显示，把「低」演成了空态
                      （2026-12-23 本地浏览器实测抓到）。 */}
                  <span
                    className={
                      m.priority >= 2 ? PRIORITY_HOT : ""
                    }
                  >
                    {tk.priorityNames[m.priority] ?? m.priority}
                  </span>
                </td>
                <td className="hidden text-xs text-sub md:table-cell">
                  <span
                    title={new Date(m.created_at).toLocaleString(
                      dateLocale(locale),
                    )}
                  >
                    {timeAgo(m.created_at, dict.common)}
                  </span>
                </td>
                <td className="hidden text-right md:table-cell">
                  <button
                    type="button"
                    onClick={() => onEditToggle(m.id, m.assigned_to)}
                    aria-expanded={editId === m.id}
                    data-edit="cell"
                    className={EDIT_BTN}
                  >
                    {tk.updateBtn}
                  </button>
                </td>
              </tr>
              {editId === m.id && (
                <tr className="bg-[var(--row-veil-soft)]">
                  {/* 窄屏：表格比视口宽（横滚），colSpan 单元格跟着
                      表格走会把表单右侧挤出可视区（2026-12-23 本地 390
                      量到指派框/提交/关闭不在视口内）。sticky left-0 +
                      限宽让表单钉在可视区里。 */}
                  <td colSpan={8} className="px-4 py-2">
                    <TicketEditForm
                      tk={tk}
                      id={m.id}
                      form={editForm}
                      setForm={setEditForm}
                      busy={editBusy}
                      onUpdate={onUpdate}
                      onClose={onEditClose}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {deskRows !== null && deskRows.length === 0 && (
            <tr>
              <td colSpan={8} className="py-6 text-center text-sub">
                {t.emptyDesk}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const BODY_BOX =
  "mt-2 whitespace-pre-wrap rounded-[var(--r-sm)] border border-dashed " +
  "border-[var(--compat-line)] bg-[var(--compat-cream)] p-2 text-sm";
const ANSWER_TA =
  "min-h-[70px] rounded-[var(--r-sm)] border border-[var(--compat-line)] " +
  "bg-[var(--compat-paper)] px-3 py-2 text-sm";
const SEND_BTN =
  "min-h-11 w-fit rounded-full bg-[var(--sky-deep)] px-4 text-xs font-bold " +
  "text-[var(--text-on-accent)] disabled:opacity-50";
const SENDER_CELL = "whitespace-nowrap text-sky";
const PRIORITY_HOT = "font-bold text-warn";
const EDIT_BTN =
  "min-h-11 rounded-full border border-line px-3 text-xs font-bold";

/** 工单四态 → Badge 语义色档（主题自适应；此前 tickets 用的
 *  bg-sun/30 / bg-sky-soft 是语义色直写，夜间主题不适配）。
 *  新 / 处理中 = brand（待值班员动手）；待确认 = success（等用户）；
 *  已关闭 = neutral。 */
function statusTone(s: number): "brand" | "success" | "neutral" {
  return s <= 1 ? "brand" : s === 2 ? "success" : "neutral";
}
