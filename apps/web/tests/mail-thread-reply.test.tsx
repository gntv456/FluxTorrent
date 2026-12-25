import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  api: { post: mocks.post, get: vi.fn() },
}));
vi.mock("@/components/forum-markdown", () => ({
  MarkdownRenderer: ({ source }: { source: string }) => <div>{source}</div>,
}));

import { ThreadRead } from "@/components/mail/mail-read-thread";
import type { ThreadMsg, ThreadRow } from "@/components/mail/types";

const thread: ThreadRow = {
  other_id: 7, other_name: "alice", n: 2, unread: 0, n_mine: 1,
  last_id: 12, last_subject: "你好", last_body: "在吗",
  last_at: "2026-12-24T00:00:00Z", last_from_me: false,
  needs_reply: false, i_started: false,
};
// 与真实 API 一致：最新在前（repo::staff_pm::pm_with ORDER BY id DESC）。
const msgs: ThreadMsg[] = [
  {
    id: 12, sender_name: "alice", subject: "你好", body: "在吗",
    created_at: "2026-12-24T00:01:00Z", unread: false, from_me: false,
  },
  {
    id: 11, sender_name: "我", subject: "你好", body: "在的",
    created_at: "2026-12-24T00:00:00Z", unread: false, from_me: true,
  },
];

function view(msgsError = false, onSent = vi.fn(), rows = msgs,
  threadOverride: Partial<ThreadRow> = {}) {
  return {
    onSent,
    ui: (
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <ThreadRead
          thread={{ ...thread, ...threadOverride }} msgs={rows}
          msgsError={msgsError} rootName="SYS"
          kind="pm" view="pm" onRead={vi.fn()} onSent={onSent}
          onForward={vi.fn()} onDelete={vi.fn()}
        />
      </LocaleProvider>
    ),
  };
}

beforeEach(() => mocks.post.mockReset().mockResolvedValue({}));

describe("ThreadRead：底部回复与子请求失败", () => {
  it("回复带最后一条对方来信的 reply_to", async () => {
    render(view().ui);
    fireEvent.change(screen.getByLabelText(zhCN.messages.reply), {
      target: { value: "收到" },
    });
    fireEvent.click(screen.getByRole("button", { name: zhCN.messages.send }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages",
      expect.objectContaining({ to: "alice", reply_to: 12, body: "收到" }),
    ));
  });

  it("多条来信仍回复最新那条（不依赖数组顺序），展示按时间升序", async () => {
    const many: ThreadMsg[] = [
      { ...msgs[0], id: 14, body: "newest", from_me: true,
        created_at: "2026-12-24T00:03:00Z" },
      { ...msgs[0], id: 13, body: "new-in",
        created_at: "2026-12-24T00:02:00Z" },
      { ...msgs[0], id: 12, body: "mid-in",
        created_at: "2026-12-24T00:01:00Z" },
      { ...msgs[1], id: 11, body: "old-me",
        created_at: "2026-12-24T00:00:00Z" },
    ];
    const { ui } = view(false, vi.fn(), many);
    const { container } = render(ui);
    expect(Array.from(container.querySelectorAll(".mail__tl-body"),
      (n) => n.textContent)).toEqual(["old-me", "mid-in", "new-in", "newest"]);
    fireEvent.change(screen.getByLabelText(zhCN.messages.reply), {
      target: { value: "收到" },
    });
    fireEvent.click(screen.getByRole("button", { name: zhCN.messages.send }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages",
      expect.objectContaining({ to: "alice", reply_to: 13, body: "收到" }),
    ));
  });

  it("超过单次 200 条限制时明确告知只展示最近 N 条", () => {
    const { ui } = view(false, vi.fn(), msgs, { n: 250 });
    render(ui);
    const label = zhCN.mail.threadShown
      .replace("{shown}", "2").replace("{n}", "250");
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("拉取失败可点重试触发 onSent", () => {
    const { ui, onSent } = view(true);
    render(ui);
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.loadFailed }));
    expect(onSent).toHaveBeenCalledTimes(1);
  });
});
