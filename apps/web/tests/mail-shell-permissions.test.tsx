import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";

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

beforeEach(() => {
  for (const f of [mocks.get, mocks.post, mocks.pagedGet, mocks.replace]) {
    f.mockReset();
  }
  mocks.params = new URLSearchParams("v=inbox");
  mocks.post.mockResolvedValue({});
  mocks.pagedGet.mockResolvedValue({ items: [], total: 0, hasMore: false });
  mocks.get.mockImplementation((url: string) => {
    if (url === "/api/v1/me/badges") {
      return Promise.resolve({
        unread: 0, notices_unread: 0, tickets: 0, staff: null,
      });
    }
    return Promise.resolve([]);
  });
});

describe("员工视图按真实 staff.message 权限渲染（覆盖 class 兜底）", () => {
  it("权限拒绝覆盖 class：员工不再看见/加载员工队列，回落我的工单", async () => {
    render(<MailShell isStaff />);
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith(
      "/api/v1/me/staffmessages",
    ));
    await waitFor(() => expect(screen.queryByRole("button", {
      name: zhCN.mail.inbox,
    })).toBeNull());
  });

  it("权限授予覆盖 class：非员工可见并按权限加载用户来信", async () => {
    mocks.get.mockImplementation((url: string) => {
      if (url === "/api/v1/me/badges") {
        return Promise.resolve({
          unread: 0, notices_unread: 0, tickets: 0,
          staff: { staffbox: 0, alerts: 0 },
        });
      }
      return Promise.resolve([]);
    });
    render(<MailShell isStaff={false} />);
    await waitFor(() => expect(mocks.pagedGet).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/staffmessages?open=1"),
    ));
    await screen.findByRole("button", { name: zhCN.mail.inbox });
  });
});
