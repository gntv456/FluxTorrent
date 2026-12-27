/**
 * 信箱（2026-12-23 重设计）共享契约：视图键、侧栏项、行结构。
 *
 * 纯类型 + 纯函数，零 UI、零请求——侧栏「谁看到什么」的规则只住这里，
 * 侧栏组件与状态 hook 都读它。身份差异只有一处：管理组看到「用户来信 /
 * 系统告警」两个队列项（实测 11 个等级：会员 0–21 一致、管理组 91–99 一致）。
 */

/** 顶级视图键（URL `?v=` 的取值；也是侧栏/胶囊的 key） */
export type MailView =
  | "pm" // 私信
  | "notices" // 通知（系统消息）
  | "sent" // 已发送
  | "tickets" // 管理组 › 我的工单
  | "replies" // 管理组 › 管理组回信
  | "inbox" // 管理组 › 用户来信（员工）
  | "alerts"; // 管理组 › 系统告警（员工）

/** 队列类视图（员工专属） */
export const STAFF_VIEWS: readonly MailView[] = ["inbox", "alerts"];

/** 私信类视图（走 /messages/* 接口的三个） */
export type PmView = "pm" | "notices" | "sent";

export function isPmView(v: MailView): v is PmView {
  return v === "pm" || v === "notices" || v === "sent";
}

export function isStaffView(v: MailView): boolean {
  return STAFF_VIEWS.includes(v);
}

/** 把任意字符串安全地收成视图键（旧链接 / 手输 URL） */
export function toMailView(s: string | null | undefined): MailView {
  const v = s ?? "";
  if (
    v === "pm" ||
    v === "notices" ||
    v === "sent" ||
    v === "tickets" ||
    v === "replies" ||
    v === "inbox" ||
    v === "alerts"
  ) {
    return v;
  }
  return "pm";
}

export interface NavItem {
  key: MailView;
  /** 一级还是「管理组」下的二级 */
  group: "top" | "staff";
}

/** 侧栏项顺序：顶级 → 文件夹（调用方插入）→ 管理组。 */
export const NAV_ORDER: readonly MailView[] = [
  "pm",
  "notices",
  "sent",
  "tickets",
  "replies",
  "inbox",
  "alerts",
];

/** 一张侧栏/胶囊上该出现的项。员工多两项队列。 */
export function visibleViews(isStaff: boolean): MailView[] {
  return NAV_ORDER.filter((v) => !isStaffView(v) || isStaff);
}

/** 实际渲染的视图：员工专属视图对会员回落到「我的工单」。
 *  旧 /staffbox 转发层不知道身份，会员带着 ?v=inbox 进来不能吃一口 403
 *  （P-594 同一不变量，此前在旧页靠一次 redirect("/contactstaff")）。
 *  身份未知（null）时也回落：2026-12-23 浏览器走查抓到——此前「未知按原视图
 *  渲染」会让会员在 badges 往返前先对 /staffmessages 发一口 403。宁可首帧
 *  是工单列表（员工随后由 RSC 传入的 isStaff 纠正），也不发越权请求。 */
export function resolveView(
  raw: MailView,
  isStaff: boolean | null,
): MailView {
  if (!isStaffView(raw)) return raw;
  return isStaff === true ? raw : "tickets";
}

/** 角标里的身份位（badges.staff !== null ⇒ 员工）——RSC 没传 isStaff 时的兜底 */
export function isStaffFromBadges(
  b: { staff?: unknown | null } | null,
): boolean | null {
  if (b === null) return null;
  return b.staff !== null && b.staff !== undefined;
}

/** 身份优先级：服务端权限结果（badges.staff）优先，未知时才用 class 兜底。 */
export function resolveIsStaff(
  badgeStaff: boolean | null,
  classStaff: boolean | null,
): boolean {
  return badgeStaff ?? classStaff ?? false;
}

/** 私信行（/messages/{inbox,sent} 的行 + 本地派生） */
export interface PmRow {
  id: number;
  counterpart: string | null;
  subject: string;
  body: string;
  read_at: string | null;
  created_at: string;
  unread?: boolean | null;
  folder?: number | null;
  is_system?: boolean | null;
  kind?: string | null;
  params?: Record<string, unknown> | null;
  /** 来信人数字 id（阅读窗格 /users/<id> 用；没有 id 就不给链接） */
  sender_id?: number | null;
}

/** 自建文件夹 */
export interface PmBox {
  id: number;
  name: string;
  count: number;
}

/** 「管理组回信」的会话行（/messages/staff?view=threads，按对方聚合） */
export interface ThreadRow {
  other_id: number;
  other_name: string | null;
  /** 消息总数（双向） */
  n: number;
  /** 对方发来、我还没读的条数 */
  unread: number;
  /** 我发出去、我这一端还看得见的条数（已发送视图按它过滤） */
  n_mine: number;
  last_id: number;
  last_subject: string;
  last_body: string;
  last_at: string;
  /** 最近一条是我发的 */
  last_from_me: boolean;
  /** 对方最后发言晚于我（在等我回） */
  needs_reply: boolean;
  /** 全是我发的（群发通知，对方没回过） */
  i_started: boolean;
}

/** 会话内一条消息（/messages/staff?with=<uid>） */
export interface ThreadMsg {
  id: number;
  sender_name: string | null;
  subject: string;
  body: string;
  created_at: string;
  unread: boolean | null;
  from_me: boolean;
}

/** 我的工单行（/me/staffmessages，0578 起带两列追问计数） */
export interface TicketRow {
  id: number;
  subject: string;
  body: string;
  ticket_status: number;
  priority: number;
  answer: string | null;
  answered_at: string | null;
  /** 最近一次答复时间（时间线分割用；answered_at 是首次答复） */
  last_answer_at: string | null;
  created_at: string;
  note_pending: number;
  note_n: number;
}

/** 一条追问 */
export interface NoteRow {
  id: number;
  staffmessage_id: number;
  sender_user_id: number | null;
  body: string;
  created_at: string;
}

/** 员工队列行（/staffmessages） */
export interface StaffRow {
  id: number;
  /** 来信人数字 id（/users/<id> 只认数字，用户名链接会 404） */
  user_id: number;
  username: string | null;
  subject: string;
  body: string;
  answered: number;
  /** 告警独立状态（0582）：0 待处理 / 1 已归档；用户来信恒 0、不读。
   *  旧后端未回该列时告警读取回退 answered。 */
  alert_state?: number;
  answered_by: string | null;
  answer: string | null;
  answered_at: string | null;
  /** 最近一次答复时间（员工侧时间线分割用；answered_at 是首次） */
  last_answer_at: string | null;
  permission: string | null;
  ticket_status: number;
  priority: number;
  assigned_to: string | null;
  created_at: string;
  /** 追问总条数 / 未答复条数（0578 起随行；告警面恒 0） */
  note_n: number;
  note_pending: number;
  /** 最后一条追问的正文（被追问的单：列表摘要换成它） */
  note_last_body: string | null;
  /** 最后一条追问的时间（员工等待时长从它起算，不是首次来信） */
  last_note_at: string | null;
}

/** 行内状态徽标：语义枚举（行组件查字典换成文案，不在这里放字面量） */
export type BadgeKind =
  | "wait" | "progress" | "done" | "closed" | "reply" | "sent" | "received";

export interface ListBadge {
  kind: BadgeKind;
  tone: "wait" | "done" | "muted";
}

/** 列表统一用的「一行」——三种数据源都摊平成这个，行组件只认它 */
export interface ListRow {
  id: number;
  /** 第一主语：发件人 / 来信人 / 主题（通知与工单） */
  title: string;
  /** 第二主语：主题或最新一条 */
  subtitle: string;
  /** 摘要 */
  snippet: string;
  time: string;
  unread: boolean;
  /** 收到的信的阅读状态；工单和仅发出消息的会话没有此状态。 */
  readState?: "unread" | "read";
  /** 行内状态徽标（可空） */
  badge?: ListBadge;
  /** 追问条数（>0 才显示「追问 N」） */
  noteN?: number;
  /** 有未答复的追问（会员：等管理组答；员工：该用户在催） */
  notePending?: boolean;
  /** 摘要就是最后一条追问正文（员工队列：给摘要加「追问：」前缀） */
  noteBody?: boolean;
  /** 员工侧等待计时起点（徽标显示「等待 X」；从追问时间起算） */
  waitSince?: string;
  /** 系统消息 */
  isSystem?: boolean;
}

/** 角标汇总（/me/badges） */
export interface Badges {
  unread?: number;
  notices_unread?: number;
  tickets?: number;
  staff?: {
    staffbox?: number;
    alerts?: number;
    cheaters?: number;
    reports?: number;
  } | null;
}
