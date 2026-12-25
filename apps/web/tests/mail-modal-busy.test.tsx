import {
  act, fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";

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

function defer<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  for (const f of [mocks.get, mocks.post, mocks.pagedGet, mocks.replace]) {
    f.mockReset();
  }
  mocks.params = new URLSearchParams("v=pm");
  mocks.post.mockResolvedValue({});
  mocks.pagedGet.mockResolvedValue({ items: [], total: 0, hasMore: false });
  mocks.get.mockImplementation((url: string) => {
    if (url === "/api/v1/me/badges") {
      return Promise.resolve({
        unread: 0, notices_unread: 0, tickets: 0, staff: null,
      });
    }
    if (url === "/api/v1/messages/boxes") return Promise.resolve([]);
    return Promise.resolve([]);
  });
});

describe("写信/举报弹窗 busy 期间不可取消", () => {
  it("写信提交在途：取消禁用、Esc 不关；完成后才关闭", async () => {
    const d = defer<Record<string, number>>();
    mocks.post.mockImplementation((url: string) =>
      url === "/api/v1/messages" ? d.promise : Promise.resolve({}));
    render(<MailShell isStaff={false} />);
    await waitFor(() => expect(mocks.get.mock.calls.some(
      ([u]) => String(u).includes("/api/v1/messages/threads"),
    )).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.compose }));
    fireEvent.change(screen.getByLabelText(zhCN.messages.to), {
      target: { value: "bob" },
    });
    fireEvent.change(screen.getByLabelText(zhCN.messages.subject), {
      target: { value: "hi" },
    });
    fireEvent.change(screen.getByLabelText(zhCN.messages.body), {
      target: { value: "hello" },
    });
    fireEvent.click(screen.getByRole("button", { name: zhCN.messages.send }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages", expect.objectContaining({ to: "bob" }),
    ));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", {
      name: zhCN.common.cancel,
    })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => { d.resolve({ id: 1 }); await d.promise; });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("举报提交在途：取消禁用、Esc 不关；完成后移除 compose 参数", async () => {
    const d = defer<Record<string, number>>();
    mocks.post.mockImplementation((url: string) =>
      url === "/api/v1/reports" ? d.promise : Promise.resolve({}));
    const view = render(<MailShell isStaff={false} />);
    await waitFor(() => expect(mocks.get.mock.calls.some(
      ([u]) => String(u).includes("/api/v1/messages/threads"),
    )).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: zhCN.mail.report }));
    const opened = String(mocks.replace.mock.calls.at(-1)?.[0] ?? "");
    expect(opened).toContain("compose=report");
    mocks.params = new URLSearchParams(opened.split("?")[1] ?? "");
    view.rerender(<MailShell isStaff={false} />);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(screen.getByLabelText(zhCN.usertools.reportId), {
      target: { value: "123" },
    });
    fireEvent.change(screen.getByLabelText(zhCN.usertools.reportReason), {
      target: { value: "rule break" },
    });
    fireEvent.click(within(dialog).getByRole("button", {
      name: zhCN.usertools.reportSubmit,
    }));
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/reports", expect.objectContaining({ ref_id: 123 }),
    ));
    expect(within(dialog).getByRole("button", {
      name: zhCN.common.cancel,
    })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    mocks.replace.mockClear();
    await act(async () => { d.resolve({ id: 9 }); await d.promise; });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled());
    expect(mocks.replace.mock.calls.at(-1)?.[0]).toBe("/mail?v=pm");
  });
});
