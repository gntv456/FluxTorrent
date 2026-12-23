import { vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";

import { StaffBox } from "@/components/staff-box";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/**
 * 管理组信箱测试夹具（staffbox-tabs / staffbox-alerts / staffbox-merge）。
 *
 * 用真实 fetch stub（连 X-Total-Count / X-Facets 响应头一起模拟，不 spy
 * pagedGet——那样测不到头解析）。告警面故意让 rows.length(50) ≠ total，
 * 用来钉「页签数字 = X-Total-Count 不是 rows.length」。
 *
 * IA v2.3 合并页签：/staffmessages（非告警面）按 open / status 过滤——
 * 用户来信夹具三种状态各有行，断言靠「请求里带了哪个参数 + 回了哪些行」。
 */

export const ROWS = 50;
export const TOTAL_ALERTS = 137;
/** 用户来信夹具：新 1 / 处理中 1 / 待确认 2 / 已关闭 1。
 *  subject 故意不带状态词——状态 pill 文字就是「新/处理中/…」，
 *  subject 再用这些词会让 getByText 命中多个。 */
const row = (
  id: number,
  subject: string,
  ticket_status: number,
  priority: number,
  assigned_to: string | null,
) => ({ id, subject, ticket_status, priority, assigned_to });
export const DESK_ROWS = [
  row(11, "下载链接失效", 0, 3, null),
  row(12, "申请上传权限", 1, 2, "a"),
  row(13, "账号换绑咨询", 2, 0, null),
  row(14, "邀请码疑问", 2, 1, "b"),
  row(15, "旧工单已处理完", 3, 0, null),
];
/** 待答复 = 新 + 处理中 = 2（= /me/badges.staff.staffbox 口径） */
export const TOTAL_DESK = 2;

function deskRow(r: (typeof DESK_ROWS)[number]) {
  return {
    ...r,
    username: "u",
    body: "b",
    answered: r.ticket_status >= 2 ? 1 : 0,
    answered_by: null,
    answer: null,
    answered_at: null,
    created_at: "2026-12-22T00:00:00Z",
    ...r,
  };
}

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
  /** 归档写口回包（默认成功归档全部传入 ids） */
  archiveResult?: (ids: number[]) => { archived: number };
}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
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
      if (alerts) {
        const total = opts?.alertTotalOverride ?? TOTAL_ALERTS;
        const rows = Array.from({ length: ROWS }, (_, i) => ({
          id: i + 1,
          username: "u",
          subject: `s${i + 1}`,
          body: "b",
          answered: 0,
          answered_by: null,
          answer: null,
          answered_at: null,
          ticket_status: 0,
          priority: 0,
          assigned_to: null,
          created_at: "2026-12-22T00:00:00Z",
        }));
        return envelope(rows, total, `cheat:${total - 2},traffic:2`);
      }
      // 用户来信面：按 open / status 过滤（与后端 list_staffmessages_faceted 同义）
      const open = u.searchParams.get("open") === "1";
      const status = u.searchParams.get("status");
      const rows = DESK_ROWS.filter((r) =>
        open
          ? r.ticket_status <= 1
          : status === null || String(r.ticket_status) === status,
      ).map(deskRow);
      return envelope(rows, rows.length);
    }
    if (p === "/api/v1/staffmessages/alerts/archive") {
      const ids = JSON.parse(String(init?.body ?? "{}")).ids as number[];
      const fn =
        opts?.archiveResult ?? ((x: number[]) => ({ archived: x.length }));
      return envelope(fn(ids));
    }
    if (p === "/api/v1/stafftickets/update") return envelope({ ok: 1 });
    throw new Error(`unexpected ${p}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** 从 stub 的 fetch 调用里取 JSON 载荷（断言写口提交了什么）。 */
export function bodyOf(call: unknown[]): Record<string, unknown> {
  const init = call[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body ?? "{}")) as Record<
    string,
    unknown
  >;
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
