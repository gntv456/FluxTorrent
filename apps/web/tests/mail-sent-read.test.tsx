import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MailShell } from "@/components/mail/mail-shell";
import type { ThreadMsg, ThreadRow } from "@/components/mail/types";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  router: { replace: vi.fn() },
  params: new URLSearchParams("v=sent&id=3"),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mocks.router,
  usePathname: () => "/mail",
  useSearchParams: () => mocks.params,
}));

vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(),
  api: { get: mocks.get, post: mocks.post },
}));

describe("已发送会话的阅读", () => {
  it("对方来信没有待处理状态，打开后只标记收到的信并清除未读提醒", async () => {
    const thread: ThreadRow = {
      other_id: 3, other_name: "alice", n: 2, unread: 1, n_mine: 1,
      last_id: 12, last_subject: "收到", last_body: "知道了",
      last_at: "2026-12-24T00:00:00Z", last_from_me: false,
      needs_reply: true, i_started: false,
    };
    const incoming: ThreadMsg = {
      id: 12, sender_name: "alice", subject: "收到", body: "知道了",
      created_at: thread.last_at, unread: true, from_me: false,
    };
    const outgoing: ThreadMsg = {
      ...incoming, id: 11, sender_name: "me", body: "请查收", from_me: true,
    };
    const sentOnly: ThreadRow = {
      ...thread, other_id: 4, other_name: "bob", n: 1, unread: 0,
      last_id: 13, last_from_me: true, i_started: true,
    };
    mocks.get.mockImplementation((url: string) => {
      if (url.includes("/messages/threads")) {
        return Promise.resolve([thread, sentOnly]);
      }
      if (url.includes("/messages/with")) {
        return Promise.resolve([incoming, outgoing]);
      }
      if (url.includes("/me/badges")) return Promise.resolve({ unread: 0 });
      return Promise.resolve([]);
    });
    let finishRead!: () => void;
    mocks.post.mockReturnValue(new Promise<void>((resolve) => {
      finishRead = resolve;
    }));

    render(<MailShell isStaff />);
    const label = await screen.findByText("对方来信");
    const row = label.closest("button");
    expect(row).toHaveAttribute("data-unread", "true");
    expect(row).toHaveTextContent("未读");
    const sent = screen.getByRole("button", { name: /bob/ });
    expect(sent).toHaveTextContent("我发出");
    expect(sent).not.toHaveTextContent(/未读|已读/);
    expect(screen.queryByText("待处理")).toBeNull();
    expect(mocks.get).toHaveBeenCalledWith(
      "/api/v1/messages/threads?limit=100&sent_only=true",
    );
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/markread", { ids: [12] },
    ));

    await act(async () => finishRead());
    await waitFor(() => expect(row).not.toHaveAttribute("data-unread"));
    expect(row).toHaveTextContent("已读");
    expect(screen.getByText("对方来信")).toBeInTheDocument();
    expect(mocks.get.mock.calls.filter(
      ([url]) => String(url).includes("/messages/threads"),
    )).toHaveLength(1);
  });
});
