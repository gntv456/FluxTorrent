import {
  render, renderHook, screen, waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import type { ThreadMsg, ThreadRow } from "@/components/mail/types";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  api: { get: mocks.get, post: mocks.post },
}));
vi.mock("@/components/forum-markdown", () => ({
  MarkdownRenderer: ({ source }: { source: string }) => <div>{source}</div>,
}));

import {
  fetchThreadPages,
  THREAD_MAX_PAGES,
  THREAD_PAGE_MEMBER,
  THREAD_PAGE_STAFF,
  useThread,
} from "@/components/mail/use-mail-fetch";
import { ThreadRead } from "@/components/mail/mail-read-thread";

function msg(id: number, over: Partial<ThreadMsg> = {}): ThreadMsg {
  return {
    id, sender_name: "alice", subject: "hi", body: "m" + id,
    created_at: new Date(Date.UTC(2026, 0, 1) + id * 1000).toISOString(),
    unread: false, from_me: false, ...over,
  };
}
function desc(start: number, end: number): ThreadMsg[] {
  const rows: ThreadMsg[] = [];
  for (let id = start; id >= end; id -= 1) rows.push(msg(id));
  return rows;
}
function offsetOf(url: string): number {
  return Number(new URL(url, "http://x").searchParams.get("offset"));
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.post.mockReset().mockResolvedValue({});
});

describe("useThread 全量分页：会员 200/页", () => {
  it("250 条跨页取齐、重叠去重、顺序保持最新在前", async () => {
    const first = desc(250, 51);
    const second = desc(60, 1);
    mocks.get.mockImplementation((url: string) => {
      const off = offsetOf(url);
      if (off === 0) return Promise.resolve(first);
      if (off === 200) return Promise.resolve(second);
      return Promise.resolve([]);
    });
    const { result, rerender } = renderHook(() => useThread(7, 0, false));
    await waitFor(() => expect(result.current.rows).not.toBeNull());
    const ids = result.current.rows!.map((m) => m.id);
    expect(ids).toEqual(Array.from({ length: 250 }, (_, i) => 250 - i));
    expect(result.current.error).toBe(false);
    expect(mocks.get.mock.calls.map(([u]) => u)).toEqual([
      "/api/v1/messages/with?other=7&limit=200&offset=0",
      "/api/v1/messages/with?other=7&limit=200&offset=200",
    ]);
    rerender();
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(THREAD_PAGE_MEMBER).toBe(200);
  });
});

describe("useThread 全量分页：员工每页被夹到 100", () => {
  it("按本页实际返回数推进 offset，250 条三页取齐", async () => {
    const pages: Record<string, ThreadMsg[]> = {
      "0": desc(250, 151),
      "100": desc(150, 51),
      "200": desc(50, 1),
    };
    mocks.get.mockImplementation((url: string) =>
      Promise.resolve(pages[String(offsetOf(url))] ?? []));
    const { result } = renderHook(() => useThread(7, 0, true));
    await waitFor(() => expect(result.current.rows).not.toBeNull());
    expect(result.current.rows!.map((m) => m.id)).toEqual(
      Array.from({ length: 250 }, (_, i) => 250 - i),
    );
    expect(mocks.get.mock.calls.map(([u]) => u)).toEqual([
      "/api/v1/messages/staff?with=7&limit=100&offset=0",
      "/api/v1/messages/staff?with=7&limit=100&offset=100",
      "/api/v1/messages/staff?with=7&limit=100&offset=200",
    ]);
    expect(THREAD_PAGE_STAFF).toBe(100);
  });

  it("整页结束再请求空页即停，不重复请求", async () => {
    const pages: Record<string, ThreadMsg[]> = {
      "0": desc(200, 101), "100": desc(100, 1), "200": [],
    };
    mocks.get.mockImplementation((url: string) =>
      Promise.resolve(pages[String(offsetOf(url))] ?? []));
    const { result } = renderHook(() => useThread(7, 0, true));
    await waitFor(() => expect(result.current.rows?.length).toBe(200));
    expect(mocks.get.mock.calls.map(([u]) => offsetOf(u)))
      .toEqual([0, 100, 200]);
  });
});

describe("useThread 防失控", () => {
  it("后端忽略 offset 反复返回同一满页：零新增即停", async () => {
    const same = desc(300, 101);
    mocks.get.mockResolvedValue(same);
    const { result } = renderHook(() => useThread(7, 0, false));
    await waitFor(() => expect(result.current.rows).toHaveLength(200));
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("无限满页时受安全页上限约束并返回已合并部分", async () => {
    mocks.get.mockImplementation((url: string) => {
      const off = offsetOf(url);
      const top = 200000 - off;
      return Promise.resolve(desc(top, top - 199));
    });
    const { result } = renderHook(() => useThread(7, 0, false));
    await waitFor(() => expect(result.current.rows).not.toBeNull(), {
      timeout: 5000,
    });
    expect(mocks.get).toHaveBeenCalledTimes(THREAD_MAX_PAGES);
    expect(result.current.rows).toHaveLength(THREAD_MAX_PAGES * 200);
    expect(await fetchThreadPages(7, false, () => false)).toEqual([]);
  });
});

function threadOf(n: number, unread: number): ThreadRow {
  return {
    other_id: 7, other_name: "alice", n, unread, n_mine: 1,
    last_id: n, last_subject: "hi", last_body: "yo",
    last_at: new Date().toISOString(), last_from_me: false,
    needs_reply: false, i_started: false,
  };
}

describe("跨页全量取完后标读与提示", () => {
  it("250 条会话跨页加载，全部对方未读 ids 一次标记并按实际数回传", async () => {
    const all = desc(250, 1);
    for (const m of all) {
      if (m.id === 250 || m.id === 150 || m.id === 2) m.unread = true;
    }
    const first = all.slice(0, 200);
    const second = all.slice(200);
    mocks.get.mockImplementation((url: string) =>
      Promise.resolve(offsetOf(url) === 0 ? first : second));
    mocks.post.mockResolvedValue({ updated: 3 });
    const onRead = vi.fn();
    const thread = threadOf(250, 3);
    function Probe() {
      const f = useThread(7, 0, false);
      return (
        <ThreadRead thread={thread} msgs={f.rows} msgsError={f.error}
          rootName="SYS" kind="pm" view="pm" onRead={onRead}
          onSent={vi.fn()} onForward={vi.fn()} onDelete={vi.fn()} />
      );
    }
    render(<Probe />);
    await waitFor(() => expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/markread", { ids: [250, 150, 2] },
    ));
    await waitFor(() => expect(onRead).toHaveBeenCalledWith(thread, 3));
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(screen.getByText(
      zhCN.mail.threadCount.replace("{n}", "250"),
    )).toBeInTheDocument();
    expect(screen.queryByText(
      zhCN.mail.threadShown.replace("{shown}", "250").replace("{n}", "250"),
    )).toBeNull();
  });

  it("服务端实际 updated 小于未读 ids 时只按实际数扣减，不硬清零", async () => {
    const msgs = [
      msg(3, { unread: true }), msg(2, { unread: true }),
      msg(1, { unread: true }),
    ];
    mocks.post.mockResolvedValue({ updated: 2 });
    const onRead = vi.fn();
    const thread = threadOf(3, 3);
    render(
      <ThreadRead thread={thread} msgs={msgs} msgsError={false}
        rootName="SYS" kind="pm" view="pm" onRead={onRead}
        onSent={vi.fn()} onForward={vi.fn()} onDelete={vi.fn()} />,
    );
    await waitFor(() => expect(onRead).toHaveBeenCalledWith(thread, 2));
    expect(mocks.post).toHaveBeenCalledWith(
      "/api/v1/messages/markread", { ids: [3, 2, 1] },
    );
  });
});
