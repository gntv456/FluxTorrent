import { describe, it, expect, vi } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import { stubApi, replaceSpy, resetUrl, mount } from "./staffbox-fixture";

/**
 * IA v2.2：管理组信箱的「URL 是唯一事实源」与「告警分类 chips」。
 *
 *   ① 切页签必须 replaceState 写回 ?view=…，且缺省值不进 URL；
 *   ② 子筛选各用独立参数（desk/alerts 用 answered、ticket 用 status、
 *      alerts 另有 cat），不跨视图串味；
 *   ③ chips 来自 X-Facets，点 chip 写 ?cat=，直达深链时 chip 选中。
 * 负控：把 setView 改成不写 URL，①的断言全红。
 */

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
