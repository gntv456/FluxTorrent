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

/** 管理组私信·一个会话（IA v2.4，GET /messages/staff?view=threads）：
 *  我与某位管理组成员的往来聚合成一行。`needs_reply` = 对方最后发言晚于
 *  我（对方在等我回）；`i_started` = 全是我发的（群发通知，对方没回过）。 */
export interface PmThread {
  other_id: number;
  other_name: string | null;
  /** 消息总数（双向） */
  n: number;
  /** 对方发来、我还没读的条数 */
  unread: number;
  last_id: number;
  last_subject: string;
  last_body: string;
  last_at: string;
  /** 最近一条是我发的 */
  last_from_me: boolean;
  needs_reply: boolean;
  i_started: boolean;
}

/** 会话里的一条消息（GET /messages/staff?with=uid） */
export interface PmThreadMsg {
  id: number;
  sender_id: number;
  sender_name: string | null;
  receiver_id: number;
  receiver_name: string | null;
  subject: string;
  body: string;
  created_at: string;
  read_at: string | null;
  unread: boolean | null;
  /** 这条是我发的 */
  from_me: boolean;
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
