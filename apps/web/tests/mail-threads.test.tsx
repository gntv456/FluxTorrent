import { describe, it, expect } from "vitest";
import { countLabelOf, sentThreads, threadsToList, unreadOf } from
  "@/components/mail/rows";
import { badgeText } from "@/components/mail/mail-list";
import { zhCN } from "@/i18n/zh-CN";
import type { RawRows } from "@/components/mail/use-mail-state";
import type { PmRow, ThreadRow } from "@/components/mail/types";

const T = (h: number) => `2026-12-23T${String(h).padStart(2, "0")}:00:00Z`;

const th = (over: Partial<ThreadRow>): ThreadRow => ({
  other_id: 3, other_name: "root", n: 4, unread: 0, n_mine: 2, last_id: 9,
  last_subject: "hi", last_body: "yo", last_at: T(1),
  last_from_me: true, needs_reply: false, i_started: false,
  ...over,
});

describe("IA v2.5 私信会话：rows 纯函数", () => {
  it("sentThreads：只留我发过的（n_mine>0）；i_started 不是判据", () => {
    // 我发过 2 条 → 留
    expect(sentThreads([th({})]).length).toBe(1);
    // 纯收件（对方发过、我没回）→ 不留
    const inboxOnly = th({ n_mine: 0, n: 1, last_from_me: false });
    expect(sentThreads([inboxOnly]).length).toBe(0);
    // 我群发、对方没回（i_started=true）：这恰恰**该**出现在已发送里
    const broadcast = th({ i_started: true, n: 5, n_mine: 5 });
    expect(sentThreads([broadcast]).length).toBe(1);
    // 混合列表按原序保留命中的
    const keep = th({ other_id: 7, n_mine: 1 });
    const out = sentThreads([th({ n_mine: 0 }), keep, th({})]);
    expect(out.map((t) => t.other_id)).toEqual([7, 3]);
    // 空表不炸
    expect(sentThreads([])).toEqual([]);
  });

  it("unreadOf：会话视图 → 按计数显示按钮、ids 为空（走 all=true）", () => {
    const raw: RawRows = { kind: "threads", rows: [th({ unread: 3 }), th({})] };
    // 未读数从当前 rows 现算，不再信可能陈旧的 count。
    expect(unreadOf(raw, true)).toEqual({ unreadN: 3, unreadIds: [] });
    const read = { kind: "threads" as const, rows: [th({ unread: 0 })] };
    expect(unreadOf(read, true)).toEqual({ unreadN: 0, unreadIds: [] });
  });

  it("已发送的会话：区分最后发言方向，不把对方来信当成待处理", () => {
    const returned = th({ last_from_me: false, needs_reply: true });
    const rows = threadsToList([th({}), returned], "系统", "sent");
    expect(rows.map((r) => r.badge?.kind)).toEqual(["sent", "received"]);
    expect(rows.map((r) => r.unread)).toEqual([false, false]);
    expect(badgeText("sent", zhCN.mail)).toBe("我发出");
    expect(badgeText("received", zhCN.mail)).toBe("对方来信");
    expect(threadsToList([{ ...returned, unread: 1 }], "系统", "sent")[0]
      .unread).toBe(true);
  });

  it("普通私信：仅未读提醒；管理组回信用待答复而非未读计数", () => {
    const read = th({ last_from_me: false, needs_reply: true });
    const row = threadsToList([read], "系统", "pm")[0];
    expect(row.badge).toBeUndefined();
    expect(row.unread).toBe(false);
    expect(threadsToList([{ ...read, unread: 1 }], "系统", "pm")[0]
      .unread).toBe(true);
    expect(badgeText("reply", zhCN.mail)).toBe("待回复");
    expect(countLabelOf(zhCN.mail, "replies", 3, "open")).toBe("3 待答复");
  });

  it("unreadOf：单封列表 → 按行数 + 真实消息 id", () => {
    const pm = (id: number, unread?: boolean): PmRow => ({
      id, counterpart: "x", subject: "s", body: "b", read_at: null,
      created_at: T(1), unread,
    });
    const raw: RawRows = {
      kind: "pm",
      rows: [pm(11, true), pm(12), pm(13, true)],
    };
    expect(unreadOf(raw, true)).toEqual({
      unreadN: 2,
      unreadIds: [11, 13],
    });
  });

  it("unreadOf：非私信视图 / 未加载 / 员工队列 / 工单 → 全零", () => {
    const pmRow: PmRow = {
      id: 11, counterpart: "x", subject: "s", body: "b", read_at: null,
      created_at: T(1), unread: true,
    };
    expect(unreadOf({ kind: "pm", rows: [pmRow] }, false))
      .toEqual({ unreadN: 0, unreadIds: [] });
    expect(unreadOf(null, true)).toEqual({ unreadN: 0, unreadIds: [] });
    expect(unreadOf({ kind: "staff", rows: [] }, true))
      .toEqual({ unreadN: 0, unreadIds: [] });
    expect(unreadOf({ kind: "tickets", rows: [] }, true))
      .toEqual({ unreadN: 0, unreadIds: [] });
  });
});
