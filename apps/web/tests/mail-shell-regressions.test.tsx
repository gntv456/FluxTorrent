import {
  act, fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import type {
  PmRow, StaffRow, ThreadMsg, ThreadRow,
} from "@/components/mail/types";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), pagedGet: vi.fn(), replace: vi.fn(),
  params: new URLSearchParams("v=pm"),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  usePathname: () => "/mail",
  useSearchParams: () => mocks.params,
}));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  api: { get: mocks.get, post: mocks.post },
  pagedGet: mocks.pagedGet,
}));
vi.mock("@/components/forum-markdown", () => ({
  MarkdownRenderer: ({ source }: { source: string }) => <div>{source}</div>,
}));

import { MailShell } from "@/components/mail/mail-shell";
import { toast } from "@/components/ui/toast";

const T0 = "2026-12-24T00:00:00Z";
const staffOne: StaffRow = {
  id: 1, user_id: 2, username: "alice", subject: "Help", body: "need",
  answered: 0, answered_by: null, answer: null, answered_at: null,
  last_answer_at: null, permission: null, ticket_status: 0, priority: 0,
  assigned_to: null, created_at: T0, note_n: 0, note_pending: 0,
  note_last_body: null, last_note_at: null,
};
const pmOne: PmRow = {
  id: 5, counterpart: "Carol", subject: "Sub", body: "Body", read_at: null,
  created_at: T0, unread: false, sender_id: 42, folder: 1,
};
function thread(id: number, name: string, unread = 0): ThreadRow {
  return {
    other_id: id, other_name: name, n: 2, unread, n_mine: 1,
    last_id: id * 10, last_subject: "hi", last_body: "yo", last_at: T0,
    last_from_me: false, needs_reply: false, i_started: false,
  };
}
function incoming(id: number, unread: boolean): ThreadMsg {
  return {
    id, sender_name: "alice", subject: "hi", body: "hello",
    created_at: T0, unread, from_me: false,
  };
}
function defer<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const okBadges = {
  unread: 0, notices_unread: 0, tickets: 0,
  staff: { staffbox: 0, alerts: 0 },
};
function emptyPage() {
  return Promise.resolve({ items: [], total: 0, hasMore: false });
}
beforeEach(() => {
  for (const f of [mocks.get, mocks.post, mocks.pagedGet, mocks.replace]) {
    f.mockReset();
  }
  mocks.params = new URLSearchParams("v=pm");
  mocks.post.mockResolvedValue({});
  mocks.pagedGet.mockImplementation(emptyPage);
  mocks.get.mockImplementation((url: string) => {
    if (url === "/api/v1/me/badges") return Promise.resolve(okBadges);
    if (url === "/api/v1/messages/boxes") return Promise.resolve([]);
    return Promise.resolve([]);
  });
});
afterEach(() => { vi.restoreAllMocks(); });
describe("MailShell 异步竞态与视图流", () => {
  it("写操作延迟完成只重拉当前视图，不把旧 raw 写回新视图", async () => {
    mocks.params = new URLSearchParams("v=inbox");
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") return Promise.resolve(okBadges);
      if (url === "/api/v1/messages/boxes") return Promise.resolve([]);
      if (url.includes("/api/v1/messages/threads")) {
        return Promise.resolve([thread(7, "Bob")]);
      }
      return Promise.resolve([]);
    });
    mocks.pagedGet.mockImplementation((url: string) => {
      if (url.includes("/api/v1/staffmessages?open=1")) {
        return Promise.resolve({ items: [staffOne], total: 1, hasMore: false });
      }
      return emptyPage();
    });
    const d = defer<Record<string, number>>();
    mocks.post.mockImplementation((url: string) =>
      url === "/api/v1/staffmessages/mark" ? d.promise : Promise.resolve({}));
    const view = render(<MailShell isStaff />);
    await screen.findByText("alice");
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.select }));
    fireEvent.click(screen.getByText("alice").closest("button")!);
    fireEvent.click(screen.getByRole("button", { name: zhCN.staffbox.mark }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/staffmessages/mark", { ids: [1] },
    ));
    mocks.params = new URLSearchParams("v=pm");
    view.rerender(<MailShell isStaff />);
    await screen.findByText("Bob");
    mocks.pagedGet.mockClear();
    mocks.get.mockClear();
    await act(async () => { d.resolve({ marked: 1 }); await d.promise; });
    await waitFor(() => expect(mocks.get.mock.calls.some(
      ([u]) => String(u).includes("/api/v1/messages/threads"),
    )).toBe(true));
    expect(mocks.pagedGet).not.toHaveBeenCalled();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.queryByText("alice")).toBeNull();
    view.unmount();
  });
  it("删除在途时导航到通知视图，失败/成功后旧回调不回滚当前 URL", async () => {
    mocks.params = new URLSearchParams("v=pm&box=1&id=5");
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") {
        return Promise.resolve({ ...okBadges, staff: null });
      }
      if (url === "/api/v1/messages/boxes") {
        return Promise.resolve([{ id: 1, name: "Box", count: 1 }]);
      }
      return Promise.resolve([]);
    });
    mocks.pagedGet.mockImplementation((url: string) => {
      if (url.includes("/api/v1/messages/inbox")) {
        if (url.includes("is_system=true")) return emptyPage();
        return Promise.resolve({ items: [pmOne], total: 1, hasMore: false });
      }
      return emptyPage();
    });
    const d = defer<Record<string, number>>();
    mocks.post.mockImplementation((url: string) =>
      url === "/api/v1/messages/delete" ? d.promise : Promise.resolve({}));
    const view = render(<MailShell isStaff={false} />);
    await screen.findByRole("heading", { name: "Sub" });
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.delete }));
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", {
      name: zhCN.ui.confirmDelete,
    }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/delete", { ids: [5] },
    ));
    mocks.params = new URLSearchParams("v=notices");
    view.rerender(<MailShell isStaff={false} />);
    await waitFor(() => expect(mocks.pagedGet).toHaveBeenCalledWith(
      expect.stringContaining("is_system=true"),
    ));
    await screen.findByText(zhCN.mail.emptyList);
    mocks.replace.mockClear();
    await act(async () => { d.resolve({ deleted: 1 }); await d.promise; });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    expect(mocks.replace.mock.calls.at(-1)?.[0]).toBe("/mail?v=notices");
    view.unmount();
  });

  it("已发送视图中新写信成功后显式重拉，保留选中会话", async () => {
    mocks.params = new URLSearchParams("v=sent&id=7");
    let threadCalls = 0;
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") {
        return Promise.resolve({ ...okBadges, staff: null });
      }
      if (url.includes("/api/v1/messages/threads")) {
        threadCalls++;
        return Promise.resolve(threadCalls === 1
          ? [thread(7, "OldGuy")]
          : [thread(7, "OldGuy"), thread(9, "NewGuy")]);
      }
      return Promise.resolve([]);
    });
    render(<MailShell isStaff={false} />);
    await waitFor(() => expect(threadCalls).toBe(1));
    await screen.findAllByText("OldGuy");
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.compose }));
    fireEvent.change(screen.getByLabelText(zhCN.messages.to), {
      target: { value: "NewGuy" },
    });
    fireEvent.change(screen.getByLabelText(zhCN.messages.subject), {
      target: { value: "hello" },
    });
    fireEvent.change(screen.getByLabelText(zhCN.messages.body), {
      target: { value: "hello body" },
    });
    const composeDialog = screen.getByRole("dialog", {
      name: zhCN.messages.composeTitle,
    });
    fireEvent.click(within(composeDialog).getByRole("button", {
      name: zhCN.messages.send,
    }));
    await waitFor(() => expect(threadCalls).toBe(2));
    await screen.findByText("NewGuy");
    await act(async () => {}); expect(threadCalls).toBe(2);
    expect(screen.getAllByText("OldGuy").length).toBeGreaterThan(0);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("打开唯一未读会话并置已读后，全部私信已读按钮隐藏", async () => {
    mocks.params = new URLSearchParams("v=pm&id=7");
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") {
        return Promise.resolve({ ...okBadges, staff: null });
      }
      if (url.includes("/api/v1/messages/threads")) {
        return Promise.resolve([thread(7, "alice", 1)]);
      }
      if (url.includes("/api/v1/messages/with")) {
        return Promise.resolve([incoming(12, true)]);
      }
      return Promise.resolve([]);
    });
    const d = defer<Record<string, number>>();
    mocks.post.mockImplementation((url: string) =>
      url === "/api/v1/messages/markread" ? d.promise : Promise.resolve({}));
    render(<MailShell isStaff={false} />);
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/markread", { ids: [12] },
    ));
    expect(screen.getByRole("button", {
      name: zhCN.mail.markAllPmRead,
    })).toBeInTheDocument();
    await act(async () => { d.resolve({ updated: 1 }); await d.promise; });
    await waitFor(() => expect(screen.queryByRole("button", {
      name: zhCN.mail.markAllPmRead,
    })).toBeNull());
  });

  it("全部已读按钮与 toast：私信全清走 all=true", async () => {
    mocks.params = new URLSearchParams("v=pm");
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") {
        return Promise.resolve({ ...okBadges, unread: 1, staff: null });
      }
      if (url.includes("/api/v1/messages/threads")) {
        return Promise.resolve([thread(7, "alice", 1)]);
      }
      return Promise.resolve([]);
    });
    const ok = vi.spyOn(toast, "success");
    render(<MailShell isStaff={false} />);
    const btn = await screen.findByRole("button", {
      name: zhCN.mail.markAllPmRead,
    });
    fireEvent.click(btn);
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/markread", { all: true },
    ));
    expect(ok).toHaveBeenCalledWith(zhCN.mail.markAllPmReadOk);
  });

  it("文件夹/搜索的已读只清所选 ids，按钮和 toast 用 subset 文案", async () => {
    mocks.params = new URLSearchParams("v=pm&q=needle");
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") {
        return Promise.resolve({ ...okBadges, unread: 1, staff: null });
      }
      if (url === "/api/v1/messages/boxes") return Promise.resolve([]);
      return Promise.resolve([]);
    });
    mocks.pagedGet.mockImplementation((url: string) => {
      if (url.includes("/api/v1/messages/inbox")) {
        return Promise.resolve({
          items: [{ ...pmOne, unread: true, folder: null }],
          total: 1, hasMore: false,
        });
      }
      return emptyPage();
    });
    const ok = vi.spyOn(toast, "success");
    render(<MailShell isStaff={false} />);
    const btn = await screen.findByRole("button", {
      name: zhCN.mail.markSelectedRead,
    });
    fireEvent.click(btn);
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/markread", { ids: [5] },
    ));
    expect(ok).toHaveBeenCalledWith(zhCN.mail.markSelectedReadOk);
  });

  it("旧 alerts 筛选降级在信箱列表上给出可见提示", async () => {
    mocks.params = new URLSearchParams(
      "v=alerts&legacy=alerts_filters",
    );
    render(<MailShell isStaff />);
    await screen.findByText(zhCN.mail.legacyAlertsFilterDropped);
  });

});
