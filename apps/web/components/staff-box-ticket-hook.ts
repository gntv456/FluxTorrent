/** 工单更新动作（从 staff-box.tsx 拆出，300 行门禁）。
 *  IA v2.3 合并页签：列表与编辑态都回到 StaffBox（编辑行紧跟数据行
 *  展开），本件只剩「提交更新」这一个动作——走既有
 *  /stafftickets/update（优先级/状态/指派任意子集），写口与规则不变。
 *
 *  指派的「未改不发」（2026-12-23 本地浏览器实测抓到）：后端把
 *  `assign: ""` 当作**清指派**（clear_assign）。此前表单无条件发 assign，
 *  值班员只想改个优先级，指派就被悄悄清掉了（#3289 实测 root → NULL）。
 *  现在表单预填当前指派人，提交时只有输入框与当前值不同才带 assign。 */

import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { TicketForm } from "@/components/staff-box-desk-edit";

/** 表单值 → 请求载荷：没填的不发；指派与当前值相同也不发。 */
export function buildUpdateBody(
  id: number,
  form: TicketForm,
  currentAssignee: string | null,
): Record<string, number | string> {
  const body: Record<string, number | string> = { id };
  if (form.priority !== "") body.priority = Number(form.priority);
  if (form.ticket_status !== "") {
    body.ticket_status = Number(form.ticket_status);
  }
  const now = (currentAssignee ?? "").trim();
  if (form.assign.trim() !== now) body.assign = form.assign.trim();
  return body;
}

export function useTicketUpdate(
  updatedLabel: string,
  netErr: string,
  onDone: () => void,
  onClose: () => void,
) {
  const [ticketMsg, setTicketMsg] = useState<string | null>(null);
  const [ticketBusy, setTicketBusy] = useState(false);

  async function updateTicket(
    id: number,
    form: TicketForm,
    currentAssignee: string | null,
  ) {
    setTicketBusy(true);
    setTicketMsg(null);
    try {
      await api.post(
        "/api/v1/stafftickets/update",
        buildUpdateBody(id, form, currentAssignee),
      );
      setTicketMsg(updatedLabel);
      onClose();
      onDone();
    } catch (e) {
      setTicketMsg(e instanceof ApiError ? e.message : netErr);
    } finally {
      setTicketBusy(false);
    }
  }

  return { ticketMsg, ticketBusy, updateTicket };
}
