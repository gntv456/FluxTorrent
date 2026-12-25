import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CheatEventsTable } from "@/components/cheat-events-table";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const { get, post } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));
vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return { ...actual, api: { get, post } };
});

type Row = {
  id: number;
  user_id: number;
  username: string | null;
  agent: string;
  peer_ip: null;
  reason: string;
  hits: number;
  first_seen: string;
  last_seen: string;
  resolved_at: null;
};

function ev(
  id: number,
  user_id: number,
  agent: string,
  last_seen = "2026-12-24T00:00:00Z",
): Row {
  return {
    id,
    user_id,
    username: user_id === 0 ? null : `u${user_id}`,
    agent,
    peer_ip: null,
    reason: `reason-${id}`,
    hits: 1,
    first_seen: last_seen,
    last_seen,
    resolved_at: null,
  };
}

function mount() {
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <CheatEventsTable />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

describe("cheat events grouped API", () => {
  it("50 条 uid A + 1 条 uid B：不为 A 饿死 B，并标注真实 total", async () => {
    const rows = Array.from({ length: 50 }, (_, i) =>
      ev(100 + i, 7, `reset:${i}`, `2026-12-24T00:00:${i}Z`),
    );
    rows.push(ev(200, 8, "ghost:aa", "2026-12-23T00:00:00Z"));
    get.mockImplementation(async (path: string) => {
      expect(path).toContain("grouped=1");
      expect(path).not.toContain("limit=");
      return { items: rows, total: 51 };
    });
    mount();
    expect(await screen.findByText("u7")).toBeTruthy();
    expect(screen.getByText("u8")).toBeTruthy();
    expect(
      screen.getByText(
        zhCN.cheaterbox.groupCount.replace("{n}", "51"),
      ),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button", {
        name: zhCN.cheaterbox.groupExpand,
      }),
    ).toHaveLength(2);
  });

  it("展开组后按原事件 id 处置，而不是按组 id", async () => {
    const rows = [
      ev(101, 7, "reset:1", "2026-12-24T00:00:02Z"),
      ev(202, 8, "ghost:aa", "2026-12-24T00:00:01Z"),
    ];
    get.mockResolvedValue({ items: rows, total: 2 });
    post.mockResolvedValue({});
    mount();
    const expand = await screen.findAllByRole("button", {
      name: zhCN.cheaterbox.groupExpand,
    });
    fireEvent.click(expand[1]);
    expect(await screen.findByText("reason-202")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: zhCN.cheaterbox.resolve }),
    );
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        "/api/v1/admin/cheat-events/resolve",
        { id: 202, resolved: true },
      ),
    );
  });

  it("user_id=0 的种子级系统事件分开显示，不渲染 /users/0 链接", async () => {
    const rows = [
      ev(301, 0, "torrent:23926", "2026-12-24T00:00:02Z"),
      ev(302, 0, "torrent:23927", "2026-12-24T00:00:01Z"),
    ];
    get.mockResolvedValue({ items: rows, total: 2 });
    mount();
    expect(await screen.findByText("torrent:23926")).toBeTruthy();
    expect(screen.getByText("torrent:23927")).toBeTruthy();
    expect(
      document.querySelector('a[href="/users/0"]'),
    ).toBeNull();
    expect(
      screen.getAllByRole("button", {
        name: zhCN.cheaterbox.groupExpand,
      }),
    ).toHaveLength(2);
  });
});
