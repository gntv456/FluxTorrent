/**
 * 信箱行摊平（2026-12-23 重设计）：三种数据源 → 一种 ListRow。
 *
 * 纯函数、零 UI：列表栏只认 ListRow，不关心数据来自私信、工单还是员工
 * 队列。徽标只给**语义枚举**（BadgeKind），文案由行组件查字典——这里
 * 不放任何用户可见字面量（i18n 门禁）。
 */

import type {
  ListRow,
  PmRow,
  StaffRow,
  ThreadRow,
  TicketRow,
} from "./types";

const clip = (s: string, n = 80) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** 会话行 → 列表行：标题 = 对方，第二行 = 最后一条主题，摘要 = 最后一条正文 */
export function threadsToList(rows: ThreadRow[], root: string): ListRow[] {
  return rows.map((th) => ({
    id: th.other_id,
    title: th.other_name ?? root,
    subtitle: clip(th.last_subject, 60),
    snippet: clip(th.last_body),
    time: th.last_at,
    // 未读 = 对方发来没读的；「待回复」也用未读态提醒（它更需要动手）
    unread: th.unread > 0 || th.needs_reply,
    badge: th.needs_reply ? { kind: "wait", tone: "wait" } : undefined,
  }));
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

export function staffToList(rows: StaffRow[], nobody: string): ListRow[] {
  return rows.map((s) => {
    // 被追问的单：摘要换成追问内容（值班员不点开就知道用户补了什么）；
    // 等待时长从追问时间起算（没追问过才从来信时间起算）
    const hasNote = s.note_pending > 0 && !!s.note_last_body;
    return {
      id: s.id,
      title: s.username ?? nobody,
      subtitle: s.subject,
      snippet: clip(hasNote ? s.note_last_body! : s.body),
      // 最新活动时间：追问 > 来信
      time: s.last_note_at ?? s.created_at,
      unread: s.answered === 0,
      badge: ticketBadge(s.ticket_status, true),
      noteN: s.note_n > 0 ? s.note_n : undefined,
      notePending: s.note_pending > 0,
      noteBody: hasNote,
      waitSince:
        s.answered === 0 ? (s.last_note_at ?? s.created_at) : undefined,
    };
  });
}
