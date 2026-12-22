import { vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";

import { StaffBox } from "@/components/staff-box";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/**
 * 管理组信箱测试夹具（staffbox-tabs / staffbox-alerts 两个测试文件共用）。
 *
 * 用真实 fetch stub（连 X-Total-Count / X-Facets 响应头一起模拟，不 spy
 * pagedGet——那样测不到头解析）。告警面故意让 rows.length(50) ≠ total，
 * 用来钉「页签数字 = X-Total-Count 不是 rows.length」。
 */

export const ROWS = 50;
export const TOTAL_ALERTS = 137;
export const TOTAL_DESK = 3;

export function envelope(data: unknown, total?: number, facets?: string) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (total !== undefined) headers["x-total-count"] = String(total);
  if (facets !== undefined) headers["x-facets"] = facets;
  return {
    // 真实 fetch Response 一定带 ok/status；StaffAlerts 走裸 fetch 读
    // X-Total-Count / X-Facets 两个头，stub 必须把这两个字段给全
    ok: true,
    status: 200,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    json: async () => ({ code: 0, message: "ok", data, request_id: "t" }),
  } as unknown as Response;
}

export function stubApi(opts?: {
  alertTotalOverride?: number;
  badgeAlerts?: number;
}) {
  const fetchMock = vi.fn(async (url: string) => {
    const u = new URL(url, "http://x");
    const p = u.pathname;
    if (p === "/api/v1/messages/staff") return envelope([]);
    if (p === "/api/v1/me/badges")
      return envelope({
        unread: 0,
        tickets: 0,
        friend_requests: 0,
        staff: {
          reports: 0,
          cheaters: 0,
          staffbox: TOTAL_DESK,
          alerts: opts?.badgeAlerts ?? 0,
        },
      });
    if (p === "/api/v1/staffmessages") {
      const alerts = u.searchParams.get("alerts") === "1";
      const n = alerts ? ROWS : TOTAL_DESK;
      const rows = Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        username: "u",
        subject: `s${i + 1}`,
        body: "b",
        answered: 0,
        answered_by: null,
        answer: null,
        answered_at: null,
        created_at: "2026-12-22T00:00:00Z",
      }));
      const total = alerts
        ? (opts?.alertTotalOverride ?? TOTAL_ALERTS)
        : TOTAL_DESK;
      const facets = alerts ? `cheat:${total - 2},traffic:2` : undefined;
      return envelope(rows, total, facets);
    }
    if (p === "/api/v1/stafftickets") return envelope([], 0);
    throw new Error(`unexpected ${p}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function replaceSpy() {
  const calls: string[] = [];
  vi.spyOn(window.history, "replaceState").mockImplementation(
    (_s, _t, url) => {
      calls.push(String(url));
    },
  );
  return calls;
}

export function mount() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <StaffBox />
    </LocaleProvider>,
  );
}

export function resetUrl(path = "/staffbox") {
  window.history.replaceState(null, "", path);
}

beforeEach(() => {
  resetUrl();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
