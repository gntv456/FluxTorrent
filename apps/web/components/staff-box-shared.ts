/** 管理组信箱共享契约（IA v2.3：从 staff-box-desk 按域拆出——
 *  desk / alerts / pm / 测试夹具都要 import，不该再挂在表格组件上）。 */

export interface MessageRow {
  id: number;
  counterpart: string | null;
  subject: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

/** 用户来信 / 系统告警列表行（GET /staffmessages）。
 *  IA v2.3：随行带工单三列（状态/优先级/指派）——合并页签后一张表
 *  既答复又改状态；告警行这三列恒为缺省值（不进工单状态机）。 */
export interface StaffMsg {
  id: number;
  username: string | null;
  subject: string;
  body: string;
  answered: number;
  answered_by: string | null;
  answer: string | null;
  answered_at: string | null;
  ticket_status: number; // 0新 1处理中 2已答复待确认 3关闭
  priority: number;
  assigned_to: string | null;
  created_at: string;
}

/** 工单四态（0078）：GET /stafftickets?status= + POST /stafftickets/update */
export interface TicketRow {
  id: number;
  username: string | null;
  subject: string;
  priority: number;
  assigned_to: string | null;
  ticket_status: number; // 0新 1处理中 2已答复待确认 3关闭
  created_at: string;
  answered_at: string | null;
  /** 答复原文（工单视图此前不携带，staff 在工单 tab 看不到答复内容） */
  answer: string | null;
}

export type TicketDict = ReturnType<
  typeof import("@/i18n/client").useI18n
>["dict"]["ticket"];

export function ticketStatusLabel(tk: TicketDict, s: number): string {
  return [tk.stNew, tk.stProgress, tk.stAnswered, tk.stClosed][s] ?? String(s);
}
