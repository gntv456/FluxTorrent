import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent, render, renderHook, screen, waitFor,
} from "@testing-library/react";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";
import type { StaffRow } from "@/components/mail/types";

const m = vi.hoisted(() => ({
  get: vi.fn(),
  pagedGet: vi.fn(),
  replace: vi.fn(),
  params: new URLSearchParams("v=alerts"),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: m.replace }),
  usePathname: () => "/mail",
  useSearchParams: () => m.params,
}));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  api: { get: m.get, post: vi.fn() },
  pagedGet: m.pagedGet,
}));

import {
  alertListPath,
  fetchAllAlertPages,
  parseAlertCat,
  parseAlertState,
} from "@/components/mail/alerts-filter";
import { AlertFilters } from "@/components/mail/mail-alert-filters";
import { isAlertPending, staffToList } from "@/components/mail/rows";
import { useMailState } from "@/components/mail/use-mail-state";

const T0 = "2026-12-24T00:00:00Z";
const alertRow = (id: number, alertState: number): StaffRow => ({
  id,
  user_id: 1,
  username: null,
  subject: `s${id}`,
  body: "b",
  answered: 0,
  alert_state: alertState,
  answered_by: null,
  answer: null,
  answered_at: null,
  last_answer_at: null,
  permission: "cheater",
  ticket_status: 0,
  priority: 0,
  assigned_to: null,
  created_at: T0,
  note_n: 0,
  note_pending: 0,
  note_last_body: null,
  last_note_at: null,
});

beforeEach(() => {
  m.get.mockReset();
  m.pagedGet.mockReset();
  m.replace.mockReset();
  m.params = new URLSearchParams("v=alerts");
  m.get.mockImplementation((url: string) => {
    if (url === "/api/v1/me/badges") {
      return Promise.resolve({
        unread: 0,
        tickets: 0,
        friend_requests: 0,
        staff: { reports: 0, cheaters: 0, staffbox: 0, alerts: 4 },
      });
    }
    return Promise.resolve([]);
  });
  m.pagedGet.mockResolvedValue({ items: [], total: 0, hasMore: false });
});

describe("告警筛选纯函数（/mail）", () => {
  it("state 解析：缺省/非法回退 0，认 1 与 all", () => {
    expect(parseAlertState(null)).toBe("0");
    expect(parseAlertState("")).toBe("0");
    expect(parseAlertState("1")).toBe("1");
    expect(parseAlertState("all")).toBe("all");
    expect(parseAlertState("7")).toBe("0");
    expect(parseAlertState("ALL")).toBe("0");
  });

  it("cat 解析：只认 6 类，其它回退全部", () => {
    for (const c of [
      "cheat", "traffic", "infra", "torrent", "security", "other",
    ]) {
      expect(parseAlertCat(c)).toBe(c);
    }
    for (const bad of [null, "", "CHEAT", "nope"]) {
      expect(parseAlertCat(bad)).toBe("");
    }
  });

  it("查询串：缺省 state=0 不写，state/cat 只带非空", () => {
    expect(alertListPath("0", "")).toBe("/api/v1/staffmessages?alerts=1");
    expect(alertListPath("1", "traffic")).toBe(
      "/api/v1/staffmessages?alerts=1&state=1&cat=traffic",
    );
    expect(alertListPath("all", "")).toBe(
      "/api/v1/staffmessages?alerts=1&state=all",
    );
  });

  it("fetchAllAlertPages 按 total 翻页并读第一页 X-Facets", async () => {
    const first = Array.from({ length: 100 }, (_, i) => alertRow(i + 1, 0));
    m.pagedGet
      .mockImplementationOnce(
        async (
          _u: string,
          _init: unknown,
          out?: { value?: string | null },
        ) => {
          if (out) out.value = "cheat:2,traffic:1,other:1";
          return { items: first, total: 101, hasMore: false };
        },
      )
      .mockResolvedValueOnce({
        items: [alertRow(101, 0)], total: 101, hasMore: false,
      });
    const res = await fetchAllAlertPages(alertListPath("0", ""));
    expect(m.pagedGet.mock.calls.map((c) => c[0])).toEqual([
      "/api/v1/staffmessages?alerts=1&per_page=100&page=1",
      "/api/v1/staffmessages?alerts=1&per_page=100&page=2",
    ]);
    expect(res.rows).toHaveLength(101);
    expect(res.total).toBe(101);
    expect(res.facets).toEqual({ cheat: 2, traffic: 1, other: 1 });
  });
});

describe("AlertFilters 组件：状态/分类写回 URL", () => {
  it("状态切换保留 cat；已选分类再点复位为空", () => {
    m.params = new URLSearchParams("v=alerts&state=1&cat=cheat");
    const facets = { cheat: 2, traffic: 1, other: 130 };
    const view = render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <AlertFilters state="1" cat="cheat" facets={facets} />
      </LocaleProvider>,
    );
    expect(
      screen.getByRole("button", { name: zhCN.staffbox.archived }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /反作弊/ }))
      .toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /其他/ }).textContent)
      .toContain("99+");
    fireEvent.click(
      screen.getByRole("button", { name: zhCN.staffbox.allAlerts }),
    );
    expect(m.replace).toHaveBeenLastCalledWith(
      "/mail?v=alerts&state=all&cat=cheat",
      { scroll: false },
    );
    view.unmount();
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <AlertFilters state="0" cat="cheat" facets={facets} />
      </LocaleProvider>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /反作弊/ }),
    );
    expect(m.replace).toHaveBeenLastCalledWith(
      "/mail?v=alerts",
      { scroll: false },
    );
  });

  it("无 facets 时不渲染分类 chips（旧后端/空态不假装有类）", () => {
    render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <AlertFilters state="0" cat="" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("button", { name: zhCN.staffbox.alertsPending }))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /反作弊/ })).toBeNull();
  });
});

describe("告警行进 staffToList（0582 口径）", () => {
  it("待处理/归档只认 alert_state，旧 answered/ticket_status 不串味", () => {
    const base: StaffRow = {
      ...alertRow(7, 1),
      answered: 0,
      ticket_status: 3,
    };
    expect(isAlertPending(base)).toBe(false);
    const archived = staffToList([base], "?")[0];
    expect(archived.unread).toBe(false);
    expect(archived.badge).toBeUndefined();
    expect(archived.notePending).toBe(false);
    expect(archived.waitSince).toBeUndefined();
    expect(isAlertPending({ ...base, answered: 1, alert_state: 0 }))
      .toBe(true);
    expect(isAlertPending({ ...base, alert_state: undefined, answered: 0 }))
      .toBe(true);
    const mail: StaffRow = {
      ...base,
      answered: 1,
      alert_state: 0,
      permission: null,
      ticket_status: 2,
    };
    const r = staffToList([mail], "?")[0];
    expect(r.unread).toBe(false);
    expect(r.badge?.kind).toBe("done");
  });
});

describe("useMailState：告警筛选走服务端 state/cat", () => {
  it("深链 state=1&cat=cheat：请求带参、回填 facets 与 total", async () => {
    m.params = new URLSearchParams("v=alerts&state=1&cat=cheat");
    m.pagedGet.mockImplementation(
      async (
        _u: string,
        _init: unknown,
        out?: { value?: string | null },
      ) => {
        if (out) out.value = "cheat:9,other:4";
        return { items: [alertRow(81, 1)], total: 9, hasMore: false };
      },
    );
    const { result } = renderHook(() => useMailState(false, true));
    await waitFor(() => {
      expect(result.current.raw?.kind).toBe("staff");
    });
    expect(m.pagedGet).toHaveBeenCalledWith(
      "/api/v1/staffmessages?alerts=1&state=1&cat=cheat&per_page=100&page=1",
      undefined,
      expect.any(Object),
    );
    expect(result.current.alertState).toBe("1");
    expect(result.current.alertCat).toBe("cheat");
    expect(result.current.count).toBe(9);
    const raw = result.current.raw;
    if (raw?.kind !== "staff") throw new Error("expected staff raw");
    expect(raw.rows[0].alert_state).toBe(1);
    expect(raw.alertFacets).toEqual({ cheat: 9, other: 4 });
  });

  it("旧 answered 别名：缺省 state 不写、answered=1 映射为 state=1", async () => {
    m.params = new URLSearchParams("v=alerts&answered=1");
    renderHook(() => useMailState(false, true));
    await waitFor(() => {
      expect(m.pagedGet).toHaveBeenCalledWith(
        "/api/v1/staffmessages?alerts=1&state=1&per_page=100&page=1",
        undefined,
        expect.any(Object),
      );
    });
  });
});
