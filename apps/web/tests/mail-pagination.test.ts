import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PmRow, StaffRow, ThreadRow } from "@/components/mail/types";

const m = vi.hoisted(() => ({ get: vi.fn(), pagedGet: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  api: { get: m.get },
  pagedGet: m.pagedGet,
}));

import {
  fetchAllMessagePages,
  fetchAllStaffPages,
  fetchAllThreads,
} from "@/components/mail/fetch-all";

const threads = (n: number, start = 0) =>
  Array.from({ length: n }, (_, i) =>
    ({ other_id: start + i + 1 } as unknown as ThreadRow));
const pms = (n: number, start = 0) =>
  Array.from({ length: n }, (_, i) =>
    ({ id: start + i + 1 } as unknown as PmRow));
const staffs = (n: number, start = 0) =>
  Array.from({ length: n }, (_, i) =>
    ({ id: start + i + 1 } as unknown as StaffRow));

beforeEach(() => {
  m.get.mockReset();
  m.pagedGet.mockReset();
});

describe("fetchAllThreads：超过一页的会话翻完", () => {
  it("满页继续、短页停止，翻页带 offset", async () => {
    m.get
      .mockResolvedValueOnce(threads(100))
      .mockResolvedValueOnce(threads(5, 100));
    const rows = await fetchAllThreads("/api/v1/messages/threads", {
      sent_only: "true",
    });
    expect(rows).toHaveLength(105);
    expect(m.get.mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/messages/threads?limit=100&sent_only=true",
      "/api/v1/messages/threads?limit=100&sent_only=true&offset=100",
    ]);
  });

  it("短页不发第二轮", async () => {
    m.get.mockResolvedValueOnce(threads(3));
    expect(await fetchAllThreads("/api/v1/messages/threads")).toHaveLength(3);
    expect(m.get).toHaveBeenCalledTimes(1);
  });

  it("旧 API 忽略 offset 原样重放时不重复、不死循环", async () => {
    m.get.mockResolvedValue(threads(100));
    expect(await fetchAllThreads("/api/v1/messages/threads")).toHaveLength(100);
    expect(m.get).toHaveBeenCalledTimes(2);
  });
});

describe("fetchAllMessagePages：通知单封按 hasMore 翻完", () => {
  it("追加 offset 直到 hasMore=false", async () => {
    m.pagedGet
      .mockResolvedValueOnce({ items: pms(100), total: 103, hasMore: true })
      .mockResolvedValueOnce({
        items: pms(3, 100), total: 103, hasMore: false,
      });
    const rows = await fetchAllMessagePages(
      "/api/v1/messages/inbox?limit=100&is_system=true",
    );
    expect(rows).toHaveLength(103);
    expect(m.pagedGet.mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/messages/inbox?limit=100&is_system=true&offset=0",
      "/api/v1/messages/inbox?limit=100&is_system=true&offset=100",
    ]);
  });

  it("空页即使 hasMore=true 也停", async () => {
    m.pagedGet.mockResolvedValueOnce({ items: [], total: 0, hasMore: true });
    expect(await fetchAllMessagePages("/api/v1/messages/inbox?limit=30"))
      .toEqual([]);
    expect(m.pagedGet).toHaveBeenCalledTimes(1);
  });

  it("重复页不重复入列，也不继续翻", async () => {
    m.pagedGet.mockResolvedValue({
      items: pms(100), total: 200, hasMore: true,
    });
    expect(await fetchAllMessagePages("/api/v1/messages/inbox?limit=100"))
      .toHaveLength(100);
    expect(m.pagedGet).toHaveBeenCalledTimes(2);
  });
});

describe("fetchAllStaffPages：员工队列按 total 翻完", () => {
  it("page/per_page 翻到 total；第二页短页也收", async () => {
    m.pagedGet
      .mockResolvedValueOnce({ items: staffs(100), total: 150, hasMore: false })
      .mockResolvedValueOnce({
        items: staffs(50, 100), total: 150, hasMore: false,
      });
    const rows = await fetchAllStaffPages("/api/v1/staffmessages?open=1");
    expect(rows).toHaveLength(150);
    expect(m.pagedGet.mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/staffmessages?open=1&per_page=100&page=1",
      "/api/v1/staffmessages?open=1&per_page=100&page=2",
    ]);
  });

  it("总数正好一页就不多打第二页", async () => {
    m.pagedGet.mockResolvedValueOnce({
      items: staffs(100), total: 100, hasMore: false,
    });
    expect(await fetchAllStaffPages("/api/v1/staffmessages?alerts=1"))
      .toHaveLength(100);
    expect(m.pagedGet).toHaveBeenCalledTimes(1);
  });
});
