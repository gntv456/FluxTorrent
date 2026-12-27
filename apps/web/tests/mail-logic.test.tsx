import { describe, it, expect } from "vitest";
import {
  canFollowUp,
  followUpBlock,
  NOTE_MAX,
} from "@/components/mail/mail-read-ticket";
import { splitNotes } from "@/components/mail/mail-timeline";
import { prefill } from "@/components/mail/mail-actions";
import { badgeText, rowTime } from "@/components/mail/mail-list";
import {
  isAlertPending,
  pmToList,
  staffToList,
  threadsToList,
  ticketBadge,
  ticketsToList,
} from "@/components/mail/rows";
import { noticeText } from "@/lib/notice-text";
import { zhCN } from "@/i18n/zh-CN";
import { en } from "@/i18n/en";
import type {
  NoteRow,
  PmRow,
  StaffRow,
  ThreadRow,
  TicketRow,
} from "@/components/mail/types";

/** 信箱重设计（2026-12-23）的纯逻辑：行摊平 / 徽标 / 追问规则 / 时间线分割。
 *  这些函数没有 UI、没有请求——钉住它们等于钉住「列表看到的 = 后端状态」。 */

const ticket = (over: Partial<TicketRow> = {}): TicketRow => ({
  id: 1, subject: "S", body: "B", ticket_status: 1, priority: 0,
  answer: null, answered_at: null, last_answer_at: null,
  created_at: "2026-12-23T00:00:00Z", note_pending: 0, note_n: 0, ...over,
});

const note = (id: number, at: string): NoteRow => ({
  id, staffmessage_id: 1, sender_user_id: 9,
  body: `n${id}`, created_at: at,
});

const T = (h: number) => `2026-12-23T${String(h).padStart(2, "0")}:00:00Z`;

describe("ticketBadge：工单四态 → 语义徽标", () => {
  it("会员视角四态各自可辨（0 待处理 / 1 处理中 / 2 待确认 / 3 已关闭）", () => {
    expect(ticketBadge(0)?.kind).toBe("wait");
    expect(ticketBadge(1)?.kind).toBe("progress");
    expect(ticketBadge(2)?.kind).toBe("done");
    expect(ticketBadge(3)?.kind).toBe("closed");
  });

  it("员工队列视角 0/1 合成「待处理」（对值班员都是「等我答」）", () => {
    expect(ticketBadge(0, true)?.kind).toBe("wait");
    expect(ticketBadge(1, true)?.kind).toBe("wait");
    expect(ticketBadge(2, true)?.kind).toBe("done");
  });
});

describe("canFollowUp / followUpBlock：追问规则与后端 ticket_note 同口径", () => {
  const m = { closed: "C", waitFirstReply: "W", notePendingHint: "P" };

  it("状态 1/2 且没有未答复追问 → 可追问", () => {
    expect(canFollowUp(ticket({ ticket_status: 1 }))).toBe(true);
    expect(canFollowUp(ticket({ ticket_status: 2 }))).toBe(true);
  });

  it("状态 0（管理组还没回过）不可追问，提示等首次回复", () => {
    const t = ticket({ ticket_status: 0 });
    expect(canFollowUp(t)).toBe(false);
    expect(followUpBlock(t, m)).toBe("W");
  });

  it("已关闭不可追问", () => {
    const t = ticket({ ticket_status: 3 });
    expect(canFollowUp(t)).toBe(false);
    expect(followUpBlock(t, m)).toBe("C");
  });

  it("有未答复追问时不能再追加（一次只挂一条）", () => {
    const t = ticket({ ticket_status: 1, note_pending: 1 });
    expect(canFollowUp(t)).toBe(false);
    expect(followUpBlock(t, m)).toBe("P");
  });

  it("追问被答复后（note_pending 归零）可继续", () => {
    expect(canFollowUp(ticket({ ticket_status: 1, note_pending: 0 }))).toBe(
      true,
    );
  });

  it("正文上限与后端 NOTE_MAX_CHARS 同值", () => {
    expect(NOTE_MAX).toBe(2000);
  });
});

describe("splitNotes：追问分到最新答复两侧", () => {
  it("没有答复：全部在答复前（时间线只有来信 + 追问）", () => {
    const r = splitNotes([note(1, T(1)), note(2, T(2))], null);
    expect(r.before).toHaveLength(2);
    expect(r.after).toHaveLength(0);
  });

  it("早于答复的在前、晚于答复的在后（用户追问后管理组还没回）", () => {
    const r = splitNotes(
      [note(1, T(1)), note(2, T(2)), note(3, T(5))],
      T(3),
    );
    expect(r.before.map((n) => n.id)).toEqual([1, 2]);
    expect(r.after.map((n) => n.id)).toEqual([3]);
  });

  it("与答复同刻的追问算「前」（<=，不把同秒的挤到后面）", () => {
    const r = splitNotes([note(1, T(3))], T(3));
    expect(r.before).toHaveLength(1);
  });
});

describe("ticketsToList：行上能看到的状态", () => {
  it("待确认（2）用未读态提醒——等用户动手", () => {
    expect(ticketsToList([ticket({ ticket_status: 2 })])[0].unread).toBe(true);
    expect(ticketsToList([ticket({ ticket_status: 1 })])[0].unread).toBe(false);
  });

  it("追问数 >0 才挂 noteN；未答复追问单独标 notePending", () => {
    const none = ticketsToList([ticket()])[0];
    expect(none.noteN).toBeUndefined();
    expect(none.notePending).toBe(false);
    const some = ticketsToList([ticket({ note_n: 3, note_pending: 1 })])[0];
    expect(some.noteN).toBe(3);
    expect(some.notePending).toBe(true);
  });

  it("已答复的单摘要显示最新答复，否则显示来信正文；不重复副标题", () => {
    const ans = ticketsToList([ticket({ answer: "A" })])[0];
    expect(ans.snippet).toBe("A");
    expect(ticketsToList([ticket()])[0].snippet).toBe("B");
    // 2026-12-23 目视抓到的重复：主题已在 title，subtitle 再放一遍答复
    // 与 snippet 撞成两行同字——会员行不再有副标题
    expect(ans.subtitle).toBe("");
    expect(ans.noteBody).toBeUndefined();
  });

  it("时间 = 最近一次答复（last_answer_at），不是首次 answered_at", () => {
    const t = ticket({ answered_at: T(1), last_answer_at: T(9) });
    expect(ticketsToList([t])[0].time).toBe(T(9));
  });
});

describe("pmToList / staffToList / threadsToList：三种源摊成一种行", () => {
  const pm: PmRow = {
    id: 5,
    counterpart: null,
    subject: "s",
    body: "  b  x  ",
    read_at: null,
    created_at: T(1),
    unread: true,
    is_system: true,
  };

  it("系统消息没有对端 → 标题回落「系统」；空白折叠", () => {
    const r = pmToList([pm], "SYS")[0];
    expect(r.title).toBe("SYS");
    expect(r.snippet).toBe("b x");
    expect(r.isSystem).toBe(true);
  });

  it("传了取词函数就走它（系统通知按 kind 翻译）", () => {
    const r = pmToList([pm], "SYS", (_m, part) => `T:${part}`)[0];
    expect(r.subtitle).toBe("T:s");
    expect(r.snippet).toBe("T:b");
  });

  it("员工队列：未答复 = 未读态；带追问数与未答复追问", () => {
    const s: StaffRow = {
      id: 1, user_id: 9, username: "u", subject: "s", body: "b", answered: 0,
      answered_by: null, answer: null, answered_at: null, last_answer_at: null,
      permission: null,
      ticket_status: 0, priority: 0, assigned_to: null, created_at: T(1),
      note_n: 2, note_pending: 1,
      note_last_body: "追问内容", last_note_at: T(2),
    };
    const r = staffToList([s], "?")[0];
    expect(r.unread).toBe(true);
    expect(r.readState).toBeUndefined();
    expect(r.noteN).toBe(2);
    expect(r.notePending).toBe(true);
    // 被追问的单：摘要换成追问内容；等待时长从追问时间起算
    expect(r.snippet).toBe("追问内容");
    expect(r.noteBody).toBe(true);
    expect(r.waitSince).toBe(T(2));
    expect(r.time).toBe(T(2));
    const done = staffToList([{ ...s, answered: 1 }], "?")[0];
    expect(done.unread).toBe(false);
    expect(done.waitSince).toBeUndefined();
    // 没追问：摘要回原信、等待从来信起算
    const plain = staffToList(
      [
        {
          ...s,
          note_pending: 0,
          note_n: 0,
          note_last_body: null,
          last_note_at: null,
        },
      ],
      "?",
    )[0];
    expect(plain.snippet).toBe("b");
    expect(plain.waitSince).toBe(T(1));
  });

  it("系统告警：待处理/归档只认 alert_state（0582），旧 answered 不串味", () => {
    const base: StaffRow = {
      id: 7, user_id: 9, username: "u", subject: "s", body: "b",
      answered: 0, alert_state: 1, answered_by: null, answer: null,
      answered_at: null, last_answer_at: null, permission: "cheater",
      ticket_status: 3, priority: 0, assigned_to: null, created_at: T(1),
      note_n: 0, note_pending: 0, note_last_body: null, last_note_at: null,
    };
    expect(isAlertPending(base)).toBe(false);
    const archived = staffToList([base], "?")[0];
    expect(archived.unread).toBe(false);
    // 告警不进工单四态：旧 ticket_status=3 不画「已关闭」，也不挂追问/等待
    expect(archived.badge).toBeUndefined();
    expect(archived.notePending).toBe(false);
    expect(archived.waitSince).toBeUndefined();
    // 待处理：即使旧 answered=1（历史遗留），alert_state=0 仍算未读
    const pendingRow = { ...base, answered: 1, alert_state: 0 };
    expect(isAlertPending(pendingRow)).toBe(true);
    expect(staffToList([pendingRow], "?")[0].unread).toBe(true);
    // 旧后端无 alert_state：告警面回退旧 answered
    expect(isAlertPending({ ...base, alert_state: undefined, answered: 0 }))
      .toBe(true);
    // 用户来信仍只看 answered，不被 alert_state 的默认 0 串味
    const mail: StaffRow = {
      ...base, answered: 1, alert_state: 0, permission: null,
      ticket_status: 2,
    };
    const r = staffToList([mail], "?")[0];
    expect(r.unread).toBe(false);
    expect(r.badge?.kind).toBe("done");
  });

  it("管理组回信：待回复提醒；标题 = 对方", () => {
    const th: ThreadRow = {
      other_id: 3, other_name: "root", n: 4, unread: 0, n_mine: 2, last_id: 9,
      last_subject: "hi", last_body: "yo", last_at: T(1),
      last_from_me: false, needs_reply: true, i_started: false,
    };
    const r = threadsToList([th], "S", "replies")[0];
    expect(r.id).toBe(3);
    expect(r.title).toBe("root");
    expect(r.unread).toBe(false);
    expect(r.readState).toBe("read");
    expect(r.badge?.kind).toBe("reply");
    const quiet = threadsToList(
      [{ ...th, needs_reply: false }], "S", "replies",
    )[0];
    expect(quiet.unread).toBe(false);
    expect(quiet.badge).toBeUndefined();
  });
  // IA v2.5 会话相关纯函数（sentThreads / unreadOf）见 mail-threads.test.tsx
});

describe("badgeText / rowTime：字典与时间格式", () => {
  it("四种徽标都有文案（不留空胶囊）", () => {
    const t = zhCN.mail;
    for (const k of ["wait", "progress", "done", "closed"] as const) {
      expect(badgeText(k, t).length).toBeGreaterThan(0);
    }
  });

  it("今天只显时分、更早显月日；非法时间回空串不抛", () => {
    const now = new Date();
    const today = rowTime(now.toISOString(), "zh-CN");
    expect(today).toMatch(/\d/);
    expect(rowTime("2020-01-02T03:04:05Z", "zh-CN")).toMatch(/1/);
    expect(rowTime("not-a-date", "zh-CN")).toBe("");
  });
});

describe("prefill：回复 / 转发的前缀不重复叠加", () => {
  const of: PmRow = {
    id: 1, counterpart: "bob", subject: "Hello", body: "", read_at: null,
    created_at: T(1),
  };
  it("新写：空", () => {
    expect(prefill({ kind: "new" })).toEqual({ to: "", subject: "" });
  });
  it("回复：收件人 = 对方，Re: 前缀；已有 Re: 不叠加", () => {
    expect(prefill({ kind: "reply", of })).toEqual({
      to: "bob",
      subject: "Re: Hello",
    });
    const re = prefill({
      kind: "reply",
      of: { ...of, subject: "re: Hello" },
    }).subject;
    expect(re).toBe("re: Hello");
  });
  it("转发：收件人留空，Fw: 前缀", () => {
    expect(prefill({ kind: "forward", of })).toEqual({
      to: "",
      subject: "Fw: Hello",
    });
  });
});

describe("noticeText：系统通知按 kind 现取译文（从旧消息中心迁来）", () => {
  const m = {
    subject: "raw s",
    body: "raw b",
    kind: "review_approved" as const,
    params: { name: "X" },
  };
  it("命中键 → 字典 + 插值，中英各取各的", () => {
    expect(noticeText(zhCN.messages, m, "s")).toContain("X");
    expect(noticeText(en.messages, m, "s")).toContain("X");
    expect(noticeText(zhCN.messages, m, "s")).not.toBe(
      noticeText(en.messages, m, "s"),
    );
  });
  it("未知 kind / 无 kind → 回落后端文本", () => {
    const nope = noticeText(zhCN.messages, { ...m, kind: "nope" }, "s");
    expect(nope).toBe("raw s");
    expect(noticeText(zhCN.messages, { subject: "a", body: "b" }, "b")).toBe(
      "b",
    );
  });
});
