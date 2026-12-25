import {
  act, fireEvent, render, screen, waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MailShell } from "@/components/mail/mail-shell";
import { UserMenu } from "@/components/user-menu";
import { toast } from "@/components/ui/toast";
import { zhCN } from "@/i18n/zh-CN";

const route = vi.hoisted(() => ({
  params: new URLSearchParams("v=notices&id=41"),
  router: { replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/mail",
  useSearchParams: () => route.params,
  useRouter: () => route.router,
}));

class TestStream {
  static last: TestStream;
  closed = false;
  listener?: (ev: MessageEvent) => void;
  constructor() { TestStream.last = this; }
  addEventListener(_type: string, cb: (ev: MessageEvent) => void) {
    this.listener = cb;
  }
  close() { this.closed = true; }
  send(count: number) {
    this.listener?.(new MessageEvent("unread", {
      data: JSON.stringify({ count }),
    }));
  }
}

function response(data: unknown, fail = false) {
  return new Response(JSON.stringify({
    data, code: fail ? 9000 : 0, message: fail ? "写入失败" : "ok",
  }), {
    status: fail ? 500 : 200,
    headers: { "Content-Type": "application/json" },
  });
}

function setup() {
  document.cookie = "flux.session=1; path=/";
  document.cookie = "flux_csrf=test; path=/";
  vi.stubGlobal("EventSource", TestStream);
  const unread = new Set([41, 42]);
  const writes: unknown[] = [];
  const badgeReads: number[] = [];
  let settle!: (success: boolean) => void;
  const firstWrite = new Promise<boolean>((resolve) => { settle = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const url = new URL(path, location.origin);
    switch (url.pathname) {
      case "/api/v1/me":
        return response({
          id: 1, username: "reader", uploaded: 0, downloaded: 0,
          seeding: 0, leeching: 0, unread_messages: unread.size,
        });
      case "/api/v1/me/badges":
        badgeReads.push(unread.size);
        return response({
          unread: unread.size, notices_unread: unread.size,
          staff: { staffbox: 2 },
        });
      case "/api/v1/messages/inbox":
        expect(url.searchParams.get("is_system")).toBe("true");
        return response([41, 42].map((id) => ({
          id, counterpart: "staff", kind: "mass_pm", is_system: true,
          subject: `群发通知 ${id}`, body: "正文",
          created_at: "2026-12-24T00:00:00Z", unread: unread.has(id),
        })));
      case "/api/v1/messages/markread": {
        const req = JSON.parse(String(init?.body));
        writes.push(req);
        if (writes.length === 1 && !await firstWrite) {
          return response(null, true);
        }
        if (req.all && req.notices) unread.clear();
        for (const id of req.ids ?? []) unread.delete(id);
        return response({ updated: 1 });
      }
      case "/api/v1/me/spark":
        return response({ balance: 0 });
      case "/api/v1/messages/boxes":
        return response([]);
      default:
        return response({});
    }
  }));
  return { writes, settle, badgeReads };
}

function Page({ mail = false }: { mail?: boolean }) {
  return <>
    <UserMenu loginLabel="登录" />
    {mail && <MailShell isStaff />}
  </>;
}

function badges() {
  return Array.from(document.querySelectorAll(
    ".usermenu__dot, .userbar-tool[href='/mail'] .userbar-tool__badge",
  ), (badge) => badge.textContent);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.cookie = "flux.session=; path=/; max-age=0";
  document.cookie = "flux_csrf=; path=/; max-age=0";
});

describe("头像菜单未读角标", () => {
  it("单封和全部已读立即刷新，忽略旧推送，待回复来信仍单独计数", async () => {
    const { writes, settle, badgeReads } = setup();
    const page = render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: "reader" }));
    await waitFor(() => expect(badgeReads).toEqual([2]));
    expect(badges()).toEqual(["2", "2"]);

    const initialStream = TestStream.last;
    page.rerender(<Page mail />);
    await waitFor(() => expect(writes).toEqual([{ ids: [41] }]));
    const notice = (id: number) => screen.getByRole("button", {
      name: new RegExp(`群发通知 ${id}`),
    });
    expect(notice(41)).toHaveTextContent("未读");
    expect(badges()).toEqual(["2", "2"]);
    await act(async () => settle(true));
    await waitFor(() => expect(badges()).toEqual(["1", "1"]));
    expect(notice(41)).toHaveTextContent("已读");
    expect(notice(42)).toHaveTextContent("未读");
    expect(initialStream.closed).toBe(true);
    act(() => initialStream.send(2));
    expect(badges()).toEqual(["1", "1"]);

    const ok = vi.spyOn(toast, "success");
    const markAll = screen.getByRole("button", {
      name: zhCN.mail.markAllNoticesRead,
    });
    fireEvent.click(markAll);
    await waitFor(() => expect(badges()).toEqual([]));
    await waitFor(() => expect(notice(42)).toHaveTextContent("已读"));
    expect(writes[1]).toEqual({ all: true, notices: true });
    expect(ok).toHaveBeenCalledWith(zhCN.mail.markAllNoticesReadOk);
    const staff = screen.getByRole("button", { name: /^用户来信/ });
    expect(staff).toHaveTextContent("2");
  });

  it("已读保存失败时，提醒和未读行仍保留", async () => {
    const { writes, settle } = setup();
    const error = vi.spyOn(toast, "error");
    const page = render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: "reader" }));
    const initialStream = TestStream.last;
    page.rerender(<Page mail />);
    await waitFor(() => expect(writes).toEqual([{ ids: [41] }]));
    await act(async () => settle(false));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(badges()).toEqual(["2", "2"]);
    expect(TestStream.last).toBe(initialStream);
    const row = screen.getByRole("button", { name: /群发通知 41/ });
    expect(row).toHaveAttribute("data-unread", "true");
    expect(row).toHaveTextContent("未读");
  });
});
