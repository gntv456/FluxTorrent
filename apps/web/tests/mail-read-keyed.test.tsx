import {
  act, fireEvent, render, screen, waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import type {
  StaffRow,
  ThreadMsg,
  ThreadRow,
  TicketRow,
} from "@/components/mail/types";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  api: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/components/forum-markdown", () => ({
  MarkdownRenderer: ({ source }: { source: string }) => <div>{source}</div>,
}));

import { MailRead } from "@/components/mail/mail-read";

const T0 = "2026-12-24T00:00:00Z";
const T1 = "2026-12-24T00:01:00Z";

function threadRow(id: number, name: string): ThreadRow {
  return {
    other_id: id, other_name: name, n: 1, unread: 0, n_mine: 1,
    last_id: id * 10, last_subject: "hi", last_body: "yo", last_at: T1,
    last_from_me: true, needs_reply: false, i_started: true,
  };
}

function msg(id: number, from_me: boolean, body: string): ThreadMsg {
  return {
    id, sender_name: from_me ? "me" : "alice", subject: "hi", body,
    created_at: T0, unread: false, from_me,
  };
}

function ticket(id: number): TicketRow {
  return {
    id, subject: "Ticket " + id, body: "body", ticket_status: 1,
    priority: 0, answer: null, answered_at: null, last_answer_at: null,
    created_at: T0, note_pending: 0, note_n: 0,
  };
}

function staff(id: number, name: string): StaffRow {
  return {
    id, user_id: id, username: name, subject: "Staff " + id,
    body: "body", answered: 0, answered_by: null, answer: null,
    answered_at: null, last_answer_at: null, permission: null,
    ticket_status: 0, priority: 0, assigned_to: null, created_at: T0,
    note_n: 0, note_pending: 0, note_last_body: null, last_note_at: null,
  };
}

const noop = () => {};
const base = {
  systemTitle: "SYS", textOf: (r: ThreadMsg | { subject: string; body: string },
    p: "s" | "b") => p === "s" ? r.subject : r.body,
  onRead: noop, onThreadRead: noop, onBack: noop, onReply: noop,
  onForward: noop, onDelete: noop, onChanged: noop,
};

function defer<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  mocks.get.mockReset().mockResolvedValue([]);
  mocks.post.mockReset().mockResolvedValue({});
});

describe("MailRead 按实体 key 重挂，输入态不跨实体泄漏", () => {
  it("会话 A 输入草稿 → 切 B，B 为空；A 在途完成不清 B 的草稿", async () => {
    const raw = { kind: "threads" as const, rows: [
      threadRow(7, "alice"), threadRow(8, "bob"),
    ] };
    const d = defer<unknown>();
    mocks.post.mockImplementation((url: string) =>
      url === "/api/v1/messages" ? d.promise : Promise.resolve({}));
    const ui = (id: number, msgs: ThreadMsg[]) => (
      <MailRead {...base} view="pm" raw={raw} selectedId={id}
        notes={{ rows: [], error: false }}
        threadMsgs={{ rows: msgs, error: false }} />
    );
    const a = [msg(11, true, "a-me"), msg(10, false, "a-in")];
    const b = [msg(21, true, "b-me"), msg(20, false, "b-in")];
    const { rerender } = render(ui(7, a));
    const ta = screen.getByLabelText(zhCN.messages.reply);
    fireEvent.change(ta, { target: { value: "draft A" } });
    expect(ta).toHaveValue("draft A");
    fireEvent.click(screen.getByRole("button", { name: zhCN.messages.send }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    rerender(ui(8, b));
    const tb = screen.getByLabelText(zhCN.messages.reply);
    expect(tb).toHaveValue("");
    fireEvent.change(tb, { target: { value: "draft B" } });
    await act(async () => { d.resolve({ id: 99 }); await d.promise; });
    expect(screen.getByLabelText(zhCN.messages.reply)).toHaveValue("draft B");
  });

  it("工单 A 草稿/在途追问切 B：不串稿、不清 B 草稿", async () => {
    const raw = { kind: "tickets" as const, rows: [ticket(1), ticket(2)] };
    const d = defer<unknown>();
    mocks.post.mockImplementation((url: string) =>
      url.endsWith("/note") ? d.promise : Promise.resolve({}));
    const ui = (id: number) => (
      <MailRead {...base} view="tickets" raw={raw} selectedId={id}
        notes={{ rows: [], error: false }}
        threadMsgs={{ rows: null, error: false }} />
    );
    const { rerender } = render(ui(1));
    const ta = screen.getByLabelText(zhCN.mail.myNote);
    fireEvent.change(ta, { target: { value: "ticket A" } });
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.noteSend }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    rerender(ui(2));
    const tb = screen.getByLabelText(zhCN.mail.myNote);
    expect(tb).toHaveValue("");
    fireEvent.change(tb, { target: { value: "ticket B" } });
    await act(async () => { d.resolve({}); await d.promise; });
    expect(screen.getByLabelText(zhCN.mail.myNote)).toHaveValue("ticket B");
  });

  it("员工队列 A 草稿/在途答复切 B：不串稿、不清 B 草稿", async () => {
    const raw = { kind: "staff" as const, rows: [
      staff(1, "one"), staff(2, "two"),
    ] };
    const d = defer<unknown>();
    mocks.post.mockImplementation((url: string) =>
      url.endsWith("/answer") ? d.promise : Promise.resolve({}));
    const ui = (id: number) => (
      <MailRead {...base} view="inbox" raw={raw} selectedId={id}
        notes={{ rows: [], error: false }}
        threadMsgs={{ rows: null, error: false }} />
    );
    const { rerender } = render(ui(1));
    await waitFor(() => expect(mocks.get).toHaveBeenCalled());
    const ta = screen.getByLabelText(zhCN.mail.answerPh);
    fireEvent.change(ta, { target: { value: "staff A" } });
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.answerSend }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1));
    rerender(ui(2));
    const tb = screen.getByLabelText(zhCN.mail.answerPh);
    expect(tb).toHaveValue("");
    fireEvent.change(tb, { target: { value: "staff B" } });
    await act(async () => { d.resolve({}); await d.promise; });
    expect(screen.getByLabelText(zhCN.mail.answerPh)).toHaveValue("staff B");
  });
});
