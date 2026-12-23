import { describe, it, expect } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import { stubApi, replaceSpy, mount } from "./staffbox-fixture";

/**
 * IA v2.2/v2.3：管理组信箱页签的「数字口径」。
 *
 * 钉死四件事：
 *   ① 页签数字必须来自 X-Total-Count，不是 rows.length。主站 8500+ 条
 *      告警只取回 50 行，若数字取 rows.length，值班员会以为只有 50 条。
 *   ② 值班员落在用户来信（没点开告警）时，告警页签也要有待处理数
 *      ——来源 /me/badges.staff.alerts，与顶栏红点同源。
 *   ③ 精确值不被垫底值/非缺省口径覆盖；进入告警视图只拉一次列表。
 *   ④ 用户来信页签数字 = 待答复数（新+处理中），不是全量来信数。
 * 负控（2026-12-22 实测）：去掉垫底 → ②红；去掉 null 保留 → ③红；
 * 去掉 useCallback → ③「只拉一次」红（expected 2 to be 1，连发 3 次）。
 */

describe("管理组信箱：页签数字 = X-Total-Count（不是 rows.length）", () => {
  it("用户来信：页签显示待答复数（新+处理中=2），不是全量 5", async () => {
    stubApi();
    mount();
    const desk = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.deskTab),
    });
    await waitFor(() => expect(desk.textContent).toContain("2"));
    expect(desk.textContent).not.toContain("5");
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

  it("落在用户来信（没点开告警）：告警页签仍显示待处理数（/me/badges 垫底）", async () => {
    stubApi({ badgeAlerts: 4 });
    mount();
    const alerts = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.alertTab),
    });
    // 不点告警页签，数字应从 badges.staff.alerts 来（与顶栏红点同源）
    await waitFor(() => expect(alerts.textContent).toContain("4"));
    expect(alerts.textContent).not.toContain("99+");
  });

  it("告警视图给出精确 total 后，badges 晚到不覆盖；切到非缺省口径也不清空", async () => {
    const fetchMock = stubApi({ alertTotalOverride: 73, badgeAlerts: 4 });
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.alertTab) }),
    );
    const alerts = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.alertTab),
    });
    await waitFor(() => expect(alerts.textContent).toContain("73"));
    // 切到「已归档」：子视图回传 null，页签保留 73 不清空。
    // 先等归档请求真的发出再断言——否则「清空前 DOM 还是 73」会让断言假绿
    fireEvent.click(
      await screen.findByRole("button", { name: zhCN.staffbox.archived }),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          (c: unknown[]) =>
            String(c[0]).includes("alerts=1") &&
            String(c[0]).includes("answered=1"),
        ),
      ).toBe(true),
    );
    // 让 onTotal(null) 的 setState 有机会落地
    await waitFor(() => expect(alerts.textContent).toContain("73"));
    expect(alerts.textContent).not.toContain("4");
  });

  it("进入告警视图只拉一次列表（onTotal 引用稳定；内联箭头会连发 3 次）", async () => {
    const fetchMock = stubApi({ alertTotalOverride: 73, badgeAlerts: 4 });
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(zhCN.staffbox.alertTab) }),
    );
    const alerts = screen.getByRole("button", {
      name: new RegExp(zhCN.staffbox.alertTab),
    });
    await waitFor(() => expect(alerts.textContent).toContain("73"));
    const alertsCalls = () =>
      fetchMock.mock.calls
        .filter((c: unknown[]) => String(c[0]).includes("alerts=1")).length;
    // 让 onTotal 触发的 setState 与其引发的 effect 都落地
    await new Promise((r) => setTimeout(r, 150));
    expect(alertsCalls()).toBe(1);
  });
});
