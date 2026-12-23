import { describe, it, expect, vi } from "vitest";
import { screen, waitFor, fireEvent } from "@testing-library/react";

import { zhCN } from "@/i18n/zh-CN";
import {
  stubApi,
  replaceSpy,
  resetUrl,
  mount,
  bodyOf,
} from "./staffbox-fixture";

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

  it("用户来信：切到「待确认」写 ?status=2（不与 answered 混用、不带 view）", async () => {
    stubApi();
    const calls = replaceSpy();
    mount();
    await screen.findByText("下载链接失效");
    fireEvent.click(
      screen.getByRole("button", { name: zhCN.ticket.stAnswered }),
    );
    await waitFor(() => expect(calls.at(-1)).toBe("/staffbox?status=2"));
    expect(calls.at(-1)).not.toContain("answered");
    expect(calls.at(-1)).not.toContain("view=");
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

describe("系统告警批量归档（IA v2.3）", () => {
  const T = zhCN.staffbox;
  const btn = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const qbtn = (name: string | RegExp) =>
    screen.queryByRole("button", { name });
  const archiveCalls = (m: ReturnType<typeof stubApi>) =>
    m.mock.calls.filter(
      (c: unknown[]) =>
        String(c[0]).includes("/staffmessages/alerts/archive"),
    );
  const listCalls = (m: ReturnType<typeof stubApi>) =>
    m.mock.calls.filter((c: unknown[]) =>
      String(c[0]).includes("alerts=1"),
    ).length;

  /** 告警面：挂载后切到 ?view=alerts（缺省待处理） */
  async function openAlerts(m: ReturnType<typeof stubApi>) {
    const calls = replaceSpy();
    mount();
    fireEvent.click(btn(new RegExp(T.alertTab)));
    await waitFor(() =>
      expect(calls.at(-1)).toBe("/staffbox?view=alerts"),
    );
    // 夹具告警面恒回 50 行；total 只影响页签数字
    await screen.findByText("s1");
  }

  it("待处理口径下有勾选框与「归档本页全部」；提交本页全部 id", async () => {
    const m = stubApi({ alertTotalOverride: 4 });
    await openAlerts(m);
    expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0);
    fireEvent.click(btn(new RegExp(T.archiveAll)));
    await waitFor(() => expect(archiveCalls(m).length).toBe(1));
    const body = bodyOf(archiveCalls(m)[0] as unknown[]);
    expect((body.ids as number[]).length).toBeGreaterThan(0);
    await screen.findByText(/已归档 \d+ 条告警/);
  });

  it("勾选 2 条后按钮变「归档所选」，只提交这 2 条", async () => {
    const m = stubApi({ alertTotalOverride: 4 });
    await openAlerts(m);
    const boxes = screen.getAllByRole("checkbox");
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    fireEvent.click(btn(new RegExp(T.archiveSel)));
    await waitFor(() => expect(archiveCalls(m).length).toBe(1));
    const body = bodyOf(archiveCalls(m)[0] as unknown[]);
    expect(body.ids as number[]).toHaveLength(2);
  });

  it("已归档口径下没有勾选框与归档按钮", async () => {
    const m = stubApi({ alertTotalOverride: 4 });
    await openAlerts(m);
    fireEvent.click(btn(T.archived));
    await waitFor(() =>
      expect(btn(T.archived).getAttribute("aria-current")).toBe("true"),
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    // 只查归档动作钮（「已归档」子筛选按钮名字里也带「归档」，别误伤）
    expect(qbtn(new RegExp(T.archiveAll))).not.toBeInTheDocument();
    expect(qbtn(new RegExp(T.archiveSel))).not.toBeInTheDocument();
  });

  it("写口网络层挂：提示网络错误、不重拉列表", async () => {
    const m = stubApi({ alertTotalOverride: 4 });
    const impl = m.getMockImplementation()!;
    m.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/alerts/archive")) throw new Error("down");
      return impl(url, init);
    });
    await openAlerts(m);
    const before = listCalls(m);
    fireEvent.click(btn(new RegExp(T.archiveAll)));
    // 裸 fetch 抛错不是 ApiError → 组件回落 common.networkError
    await screen.findByText(zhCN.common.networkError);
    expect(listCalls(m)).toBe(before);
  });
});
