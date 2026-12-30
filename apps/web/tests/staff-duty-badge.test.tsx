import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act, cleanup, render, screen, waitFor,
} from "@testing-library/react";
import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";
import { __resetStaffPendingForTests } from "@/components/staff-pending-store";
import { UserMenu } from "@/components/user-menu";
import { StaffDutyBadge } from "@/components/staff-duty-badge";

/** IA v2.7（2026-12-30）：顶栏常驻员工待办指示器。
 *  站长反馈：待办只有进后台才看得到。数据来自 UserMenu 那条 SSE 帧的
 *  staff 字段——指示器与 UserMenu 同屏挂载，不得另开 EventSource。 */

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  url: string;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((ev: MessageEvent) => void)[]>();
  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, cb: (ev: MessageEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown) {
    for (const cb of this.listeners.get(type) ?? []) {
      cb({ data: JSON.stringify(data) } as MessageEvent);
    }
  }
}

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      ({
        status: 200,
        headers: new Map([["content-type", "application/json"]]),
        json: async () => ({ data: { modules: {}, topbar_spark_chip: false } }),
      }) as unknown as Response,
    ),
  );
}

function renderTopbar() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <UserMenu loginLabel="登录" mods={{}} />
      <StaffDutyBadge />
    </LocaleProvider>,
  );
}

const badge = () => screen.queryByTestId("staff-duty");

beforeEach(() => {
  cleanup();
  __resetStaffPendingForTests();
  document.cookie = "flux.session=1; path=/";
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  stubFetch();
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe("StaffDutyBadge（顶栏常驻员工待办）", () => {
  it("首帧未到 / 字段缺失 / staff=null（非员工）时不渲染——普通用户永远看不到", async () => {
    renderTopbar();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
    const es = FakeEventSource.instances[0]!;
    expect(badge()).toBeNull();
    await act(async () => { es.emit("unread", { count: 3 }); });
    expect(badge()).toBeNull();
    await act(async () => { es.emit("unread", { count: 3, staff: null }); });
    expect(badge()).toBeNull();
  });

  it("staff=0（员工、队列空）渲染低调灰图标——能确认「功能在、没待办」", async () => {
    renderTopbar();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
    const es = FakeEventSource.instances[0]!;
    await act(async () => { es.emit("unread", { count: 0, staff: 0 }); });
    const el = badge();
    expect(el).not.toBeNull();
    expect(el!.getAttribute("data-idle")).toBe("1");
    expect(el!.getAttribute("href")).toBe("/admin");
    expect(el!.className).toContain("staffduty--idle");
    // 不带数字、不带 role=status（空队列不该对读屏播报）
    expect(el!.getAttribute("role")).toBeNull();
    expect(el!.textContent).not.toMatch(/\d/);
    expect(el!.getAttribute("title")).toContain("没有待处理");
  });

  it("SSE 帧 staff>0 时出现红色药丸，显示数字与可访问名；归零后转为低调态", async () => {
    renderTopbar();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
    const es = FakeEventSource.instances[0]!;
    await act(async () => { es.emit("unread", { count: 0, staff: 7 }); });
    const el = badge();
    expect(el).not.toBeNull();
    expect(el!.textContent).toContain("7");
    expect(el!.getAttribute("href")).toBe("/admin");
    // 可访问名带总数与三类来源，读屏用户不点也知道是什么
    expect(el!.getAttribute("title")).toContain("7");
    expect(el!.getAttribute("title")).toContain("来信");
    expect(el!.getAttribute("role")).toBe("status");
    await act(async () => { es.emit("unread", { count: 0, staff: 0 }); });
    // 归零：不消失，转为低调态（不再有数字、不再 role=status）
    const idle = badge();
    expect(idle).not.toBeNull();
    expect(idle!.getAttribute("data-idle")).toBe("1");
    expect(idle!.getAttribute("role")).toBeNull();
    expect(idle!.textContent).not.toMatch(/\d/);
  });

  it("超过 99 显示 99+（与信箱角标同口径）", async () => {
    renderTopbar();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
    const es = FakeEventSource.instances[0]!;
    await act(async () => { es.emit("unread", { count: 0, staff: 3580 }); });
    expect(badge()!.textContent).toContain("99+");
  });

  it("复用 UserMenu 的 SSE 连接：同屏挂载只开一条 EventSource", async () => {
    renderTopbar();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
    await act(async () => {
      FakeEventSource.instances[0]!.emit("unread", { count: 1, staff: 2 });
    });
    expect(badge()).not.toBeNull();
    expect(FakeEventSource.instances.length).toBe(1);
  });

  it("非法帧（staff 非整数 / 负数）被忽略，不渲染也不崩", async () => {
    renderTopbar();
    await waitFor(() => expect(FakeEventSource.instances.length).toBe(1));
    const es = FakeEventSource.instances[0]!;
    await act(async () => { es.emit("unread", { count: 0, staff: "abc" }); });
    expect(badge()).toBeNull();
    await act(async () => { es.emit("unread", { count: 0, staff: -3 }); });
    expect(badge()).toBeNull();
  });

  it("未登录（无会话 cookie）不连 SSE、不渲染", async () => {
    document.cookie = "flux.session=; path=/; max-age=0";
    renderTopbar();
    // 等一个宏任务，确保 effect 跑完
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(FakeEventSource.instances.length).toBe(0);
    expect(badge()).toBeNull();
  });
});
