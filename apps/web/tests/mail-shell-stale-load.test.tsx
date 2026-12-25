import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffRow, ThreadRow } from "@/components/mail/types";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), pagedGet: vi.fn(), replace: vi.fn(),
  params: new URLSearchParams("v=inbox"),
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

const T0 = "2026-12-24T00:00:00Z";
const staffOne: StaffRow = {
  id: 1, user_id: 2, username: "alice", subject: "Help", body: "need",
  answered: 0, answered_by: null, answer: null, answered_at: null,
  last_answer_at: null, permission: null, ticket_status: 0, priority: 0,
  assigned_to: null, created_at: T0, note_n: 0, note_pending: 0,
  note_last_body: null, last_note_at: null,
};
const threadBob: ThreadRow = {
  other_id: 7, other_name: "Bob", n: 1, unread: 0, n_mine: 1,
  last_id: 70, last_subject: "hi", last_body: "yo", last_at: T0,
  last_from_me: true, needs_reply: false, i_started: true,
};

function defer<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  for (const f of [mocks.get, mocks.post, mocks.pagedGet, mocks.replace]) {
    f.mockReset();
  }
  mocks.params = new URLSearchParams("v=inbox");
  mocks.post.mockResolvedValue({});
  mocks.get.mockImplementation((url: string) => {
    if (url === "/api/v1/me/badges") {
      return Promise.resolve({
        unread: 0, notices_unread: 0, tickets: 0,
        staff: { staffbox: 0, alerts: 0 },
      });
    }
    if (url === "/api/v1/messages/boxes") return Promise.resolve([]);
    if (url.includes("/api/v1/messages/threads")) {
      return Promise.resolve([threadBob]);
    }
    return Promise.resolve([]);
  });
});

describe("旧视图初始列表迟到", () => {
  it("切到私信后旧用户来信响应不覆盖当前 raw", async () => {
    const oldLoad = defer<{ items: StaffRow[]; total: number;
      hasMore: boolean }>();
    mocks.pagedGet.mockReturnValueOnce(oldLoad.promise)
      .mockResolvedValue({ items: [], total: 0, hasMore: false });
    const view = render(<MailShell isStaff />);
    await waitFor(() => expect(mocks.pagedGet).toHaveBeenCalled());
    mocks.params = new URLSearchParams("v=pm");
    view.rerender(<MailShell isStaff />);
    await screen.findByText("Bob");
    await act(async () => {
      oldLoad.resolve({ items: [staffOne], total: 1, hasMore: false });
      await oldLoad.promise;
    });
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.queryByText("alice")).toBeNull();
  });
});
