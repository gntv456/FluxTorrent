/**
 * 信箱行摊平（2026-12-23 重设计）：三种数据源 → 一种 ListRow。
 *
 * 纯函数、零 UI：列表栏只认 ListRow，不关心数据来自私信、工单还是员工
 * 队列。徽标只给**语义枚举**（BadgeKind），文案由行组件查字典——这里
 * 不放任何用户可见字面量（i18n 门禁）。
 */

import type {
  ListRow,
  MailView,
  PmRow,
  StaffRow,
  ThreadRow,
  TicketRow,
} from "./types";
import type { AlertStateFilter } from "./alerts-filter";
import type { InboxFilter, RawRows } from "./mail-state-types";

const clip = (s: string, n = 80) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** 标题旁计数要的五个字典键（带 {n} 占位） */
export interface CountDict {
  unreadCount: string;
  confirmCount: string;
  pendingCount: string;
  closedCount: string;
  unhandledCount: string;
}

/** 标题旁的计数（样图「5 待答复」「1 待确认」「3 未读」）：count 为 null
 *  或 0 时不显示；文案按视图取，员工「用户来信」再按子筛选分 */
export function countLabelOf(
  d: CountDict,
  view: MailView,
  count: number | null,
  inboxFilter: InboxFilter,
  alertState: AlertStateFilter = "0",
): string | null {
  if (count === null || count === 0) return null;
  const n = String(count);
  if (view === "pm" || view === "notices")
    return d.unreadCount.replace("{n}", n);
  if (view === "replies") return d.pendingCount.replace("{n}", n);
  if (view === "tickets") return d.confirmCount.replace("{n}", n);
  if (view === "inbox") {
    const tpl =
      inboxFilter === "open"
        ? d.pendingCount
        : inboxFilter === "2"
          ? d.confirmCount
          : d.closedCount;
    return tpl.replace("{n}", n);
  }
  if (view === "alerts" && alertState !== "0") return null;
  return d.unhandledCount.replace("{n}", n);
}

/** 私信只按实际未读提醒；已发送展示最新消息方向。
 *  只有管理组回信视图保留待回复提示（不是工单处理状态）。 */
export function threadsToList(
  rows: ThreadRow[],
  root: string,
  view: MailView,
): ListRow[] {
  return rows.map((th) => {
    const needsReply = view === "replies" && th.needs_reply;
    const unread = th.unread > 0;
    const badge: ListRow["badge"] =
      view === "sent"
        ? { kind: th.last_from_me ? "sent" : "received", tone: "muted" }
        : needsReply
          ? { kind: "reply", tone: "wait" }
          : undefined;
    return {
      id: th.other_id,
      title: th.other_name ?? root,
      subtitle: clip(th.last_subject, 60),
      snippet: clip(th.last_body),
      time: th.last_at,
      unread,
      readState: th.n > th.n_mine ? (unread ? "unread" : "read") : undefined,
      badge,
    };
  });
}

/** 「已发送」视图的会话：只留我发过至少一条的（IA v2.5）。
 *  `n_mine` = 我发出去、我这一端还看得见的条数——0 表示纯收件的会话
 *  （对方发过、我一条没回，或我回的都删了），那属于收件箱不属于已发送。
 *  ⚠ 别拿 `i_started` 反过来当判据：它是「对方从未发过」，不是我发没发。 */
export function sentThreads(rows: ThreadRow[]): ThreadRow[] {
  return rows.filter((t) => t.n_mine > 0);
}

/** 工具条「全部已读」要的两个数（IA v2.5）：
 *  - `unreadN`：按钮可见性 = 未读数。单封列表数行；会话视图拿不到消息
 *    id，用列表计数（有未读的会话数）顶上；
 *  - `unreadIds`：按 id 置已读的消息 id。会话视图给 []，让 markAllRead
 *    走 `all=true`（整个收件箱的私信）。 */
export function unreadOf(
  raw: RawRows,
  isPm: boolean,
): { unreadN: number; unreadIds: number[] } {
  if (!isPm) return { unreadN: 0, unreadIds: [] };
  if (raw?.kind === "threads") {
    const unreadN = raw.rows.reduce((n, t) => n + t.unread, 0);
    return { unreadN, unreadIds: [] };
  }
  if (raw?.kind !== "pm") return { unreadN: 0, unreadIds: [] };
  const unread = raw.rows.filter((m) => m.unread);
  return { unreadN: unread.length, unreadIds: unread.map((m) => m.id) };
}

/** 工单四态 → 徽标。会员视角：0 待处理 / 1 处理中 / 2 待确认 / 3 已关闭；
 *  员工队列视角（pending=true）0/1 都是「等我答」，合成一个「待处理」。 */
export function ticketBadge(s: number, pending = false): ListRow["badge"] {
  if (s === 2) return { kind: "done", tone: "done" };
  if (s === 3) return { kind: "closed", tone: "muted" };
  if (s === 1 && !pending) return { kind: "progress", tone: "done" };
  return { kind: "wait", tone: "wait" };
}

/** 通知行的标题 / 摘要取词（系统通知按 kind 现取译文；普通信原样） */
export type TextOf = (m: PmRow, part: "s" | "b") => string;

/** 直接用后端文本（调用方不关心切语言时用） */
export const rawText: TextOf = (m, part) => (part === "s" ? m.subject : m.body);

export function pmToList(
  rows: PmRow[],
  systemTitle: string,
  textOf: TextOf = rawText,
): ListRow[] {
  return rows.map((m) => ({
    id: m.id,
    title: m.counterpart ?? systemTitle,
    subtitle: clip(textOf(m, "s"), 80),
    snippet: clip(textOf(m, "b")),
    time: m.created_at,
    unread: !!m.unread,
    readState: m.unread === true ? "unread"
      : m.unread === false ? "read" : undefined,
    isSystem: !!m.is_system,
  }));
}

export function ticketsToList(rows: TicketRow[]): ListRow[] {
  return rows.map((t) => ({
    id: t.id,
    title: t.subject,
    // 会员行：主题一行 + 摘要一行（样图 d3 没有第二行副标题——主题已在
    // title，再放一遍会跟 snippet 重复成两行一样的字）
    subtitle: "",
    snippet: clip(t.answer ?? t.body),
    // 最新活动时间：最近一次答复 > 来信
    time: t.last_answer_at ?? t.answered_at ?? t.created_at,
    // 「待确认」= 等用户动手，用未读态（色条 + 加粗）提醒
    unread: t.ticket_status === 2,
    badge: ticketBadge(t.ticket_status),
    noteN: t.note_n > 0 ? t.note_n : undefined,
    // 有未答复的追问：用户在等，单独一枚提醒
    notePending: t.note_pending > 0,
  }));
}

/** 告警是否待处理（0582 alert_state）：0 待处理 / 1 已归档。
 *  只对告警行用；旧后端没有 alert_state 时回退旧 answered 字段。 */
export function isAlertPending(s: StaffRow): boolean {
  return (s.alert_state ?? s.answered) === 0;
}

export function staffToList(rows: StaffRow[], nobody: string): ListRow[] {
  return rows.map((s) => {
    const isAlert = !!s.permission;
    const pending = isAlert ? isAlertPending(s) : s.answered === 0;
    // 被追问的单：摘要换成追问内容（值班员不点开就知道用户补了什么）；
    // 等待时长从追问时间起算（没追问过才从来信时间起算）
    const hasNote = !isAlert && s.note_pending > 0 && !!s.note_last_body;
    return {
      id: s.id,
      title: s.username ?? nobody,
      subtitle: s.subject,
      snippet: clip(hasNote ? s.note_last_body! : s.body),
      // 最新活动时间：追问 > 来信
      time: s.last_note_at ?? s.created_at,
      unread: pending,
      // 告警不进工单四态机：ticket_status 可能是旧遗留值，不拿来画徽标
      badge: isAlert ? undefined : ticketBadge(s.ticket_status, true),
      noteN: !isAlert && s.note_n > 0 ? s.note_n : undefined,
      notePending: !isAlert && s.note_pending > 0,
      noteBody: hasNote,
      waitSince:
        !isAlert && pending ? (s.last_note_at ?? s.created_at) : undefined,
    };
  });
}
