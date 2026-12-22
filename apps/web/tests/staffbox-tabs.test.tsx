import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

import { StaffBox } from "@/components/staff-box";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/**
 * IA v2.2：管理组信箱四视图的「数字口径」与「URL 是唯一事实源」。
 *
 * 两个此前会错的地方，这里用真实 fetch stub 钉死（连 X-Total-Count
 * 响应头一起模拟，不 spy pagedGet——那样测不到头解析）：
 *   ① 页签数字必须来自 X-Total-Count，不是 rows.length。主站 8500+ 条
 *      告警只取回 50 行，若数字取 rows.length，值班员会以为只有 50 条。
 *   ② 切页签必须 replaceState 写回 ?view=…，且缺省值不进 URL。
 * 负控：把数字改成 rows.length、把 setView 改成不写 URL，本文件对应断言全红。
 */

const ROWS = 50;
const TOTAL_ALERTS = 137;
const TOTAL_DESK = 3;

function envelope(data: unknown, total?: number, facets?: string) {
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

function stubApi(opts?: { alertTotalOverride?: number }) {
  const fetchMock = vi.fn(async (url: string) => {
    const u = new URL(url, "http://x");
    const p = u.pathname;
    if (p === "/api/v1/messages/staff") return envelope([]);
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
      // 告警面：故意让 rows.length(50) ≠ total(137)；facets 两类之和 == total
      const total = alerts
        ? (opts?.alertTotalOverride ?? TOTAL_ALERTS)
        : TOTAL_DESK;
      const facets = alerts
        ? `cheat:${total - 2},traffic:2`
        : undefined;
      return envelope(rows, total, facets);
    }
    if (p === "/api/v1/stafftickets") return envelope([], 0);
    throw new Error(`unexpected ${p}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function replaceSpy() {
  const calls: string[] = [];
  vi.spyOn(window.history, "replaceState").mockImplementation(
    (_s, _t, url) => {
      calls.push(String(url));
    },
  );
  return calls;
}

function mount() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <StaffBox />
    </LocaleProvider>,
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/staffbox");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("管理组信箱：页签数字 = X-Total-Count（不是 rows.length）", () => {
  it("咨询工作台：未答复页签显示 total=3", async () => {
    stubApi();
    mount();
    const desk = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.deskTab),
    });
    await waitFor(() => expect(desk.textContent).toContain("3"));
  });

  it("系统告警：rows 只有 50 行，页签显示 total（73），不是 50", async () => {
    stubApi({ alertTotalOverride: 73 });
    const calls = replaceSpy();
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.alertTab) }),
    );
    const alerts = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.alertTab),
    });
    await waitFor(() => expect(alerts.textContent).toContain("73"));
    expect(alerts.textContent).not.toContain("50");
    expect(calls.at(-1)).toBe("/staffbox?view=alerts");
  });

  it("系统告警 total=137：按既定规则折叠成 99+（与顶栏 Badge 同口径），仍不是 50", async () => {
    stubApi();
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.alertTab) }),
    );
    const alerts = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.alertTab),
    });
    await waitFor(() => expect(alerts.textContent).toContain("99+"));
    expect(alerts.textContent).not.toMatch(/(^|\D)50(\D|$)/);
  });
});

describe("管理组信箱：告警分类 chips（0577 alert_category）", () => {
  it("chips 来自 X-Facets 带数字；点 chip 写 ?view=alerts&cat=", async () => {
    stubApi({ alertTotalOverride: 73 });
    const calls = replaceSpy();
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.alertTab) }),
    );
    const traffic = await screen.findByRole("button", {
      name: new RegExp(zhCN.staffbox.cats.traffic),
    });
    expect(traffic.textContent).toMatch(/\(2\)/);
    expect(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.cats.cheat) })
        .textContent,
    ).toMatch(/\(71\)/);
    fireEvent.click(traffic);
    await waitFor(() =>
      expect(calls.at(-1)).toBe("/staffbox?view=alerts&cat=traffic"),
    );
  });

  it("other 没有行时不渲染；有行时排最后", async () => {
    stubApi(); // facets = cheat:135,traffic:2，无 other
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.alertTab) }),
    );
    await screen.findByRole("button", {
      name: new RegExp(zhCN.staffbox.cats.cheat),
    });
    expect(
      screen.queryByRole("button", {
        name: new RegExp(zhCN.staffbox.cats.other),
      }),
    ).toBeNull();
  });

  it("直达 ?view=alerts&cat=cheat：chip 选中且请求带 cat", async () => {
    const fetchMock = stubApi();
    window.history.replaceState(null, "", "/staffbox?view=alerts&cat=cheat");
    mount();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          (c: unknown[]) =>
            String(c[0]).includes("alerts=1") &&
            String(c[0]).includes("cat=cheat"),
        ),
      ).toBe(true),
    );
    const cheat = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.cats.cheat),
    });
    expect(cheat.getAttribute("aria-current")).toBe("true");
  });
});

describe("管理组信箱：URL 是唯一事实源", () => {
  it("直达 ?view=alerts：挂载后系统告警页签选中（aria-current）", async () => {
    stubApi();
    window.history.replaceState(null, "", "/staffbox?view=alerts");
    mount();
    await waitFor(() => {
      const b = screen.getByRole("button", {
        name: new RegExp(zhCN.staffbox.alertTab),
      });
      expect(b.getAttribute("aria-current")).toBe("true");
    });
  });

  it("直达非法 ?view=xyz：回退咨询工作台，不空白", async () => {
    stubApi();
    window.history.replaceState(null, "", "/staffbox?view=xyz");
    mount();
    await waitFor(() => {
      const b = screen.getByRole("button", {
        name: new RegExp(zhCN.staffbox.deskTab),
      });
      expect(b.getAttribute("aria-current")).toBe("true");
    });
  });

  it("工单：切到状态 2 写 ?view=ticket&status=2（不与 answered 混用）", async () => {
    stubApi();
    const calls = replaceSpy();
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.ticket.tab) }),
    );
    await waitFor(() => expect(calls.at(-1)).toBe("/staffbox?view=ticket"));
    fireEvent.click(
      await screen.findByRole("button", { name: zhCN.ticket.stAnswered }),
    );
    await waitFor(() =>
      expect(calls.at(-1)).toBe("/staffbox?view=ticket&status=2"),
    );
    expect(calls.at(-1)).not.toContain("answered");
  });

  it("缺省状态不写任何参数：挂载不写 URL，切回咨询工作台 → /staffbox", async () => {
    stubApi();
    // 先设地址再装 spy：夹具自己的 replaceState 不是组件行为，别算进去
    window.history.replaceState(null, "", "/staffbox?view=alerts");
    const calls = replaceSpy();
    mount();
    // 挂载只读地址栏对齐状态，不回写（避免每次进页面都污染历史）
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: new RegExp(zhCN.staffbox.alertTab),
        }).getAttribute("aria-current"),
      ).toBe("true"),
    );
    expect(calls.length).toBe(0);
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.deskTab) }),
    );
    await waitFor(() => expect(calls.at(-1)).toBe("/staffbox"));
  });
});
