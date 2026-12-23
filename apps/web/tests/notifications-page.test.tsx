import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { zhCN } from "@/i18n/zh-CN";

/** P-590：/site-activity 回数组，通知中心却按 {data: []} 取，
 *  「全站动态」卡在任何情况下都不出现；且卡原链接 / 没有动态流。
 *
 *  IA v2.3（2026-12-23）：管理组来信卡按身份——此前它数的是
 *  /messages/staff 往来封数（主站 4001，其中 3713 是 root 群发公告），
 *  既不是信箱、又已计入「未读私信」卡；普通用户点进去还会被
 *  /staffbox 弹回 /contactstaff。现在员工 = 未答队列，会员 = 工单待确认，
 *  数字与头像工具行角标同源（/me/badges）。 */

vi.mock("@/i18n/server", () => ({
  getDict: async () => ({
    dict: zhCN,
    locale: "zh-CN",
    currency: "魔力",
  }),
}));

import { api } from "@/lib/api-client";
import NotificationsPage from "@/app/(main)/notifications/page";

const acts = [
  {
    id: 60,
    kind: "award_reveal",
    text: "「测试」期评选已揭晓",
    created_at: new Date().toISOString(),
  },
  {
    id: 59,
    kind: "subtitle_upload",
    text: "bic 上传了字幕「测试字幕」",
    created_at: new Date().toISOString(),
  },
];

/** 角标可配；身份只由 badges.staff 决定（null = 会员，对象 = 员工）——
 *  与真实接口一致：/me/overview 不返回 class_id，mock 也绝不喂它。 */
function mockApi(opts: {
  activity?: unknown | Error;
  badges?: unknown | Error;
  unread?: number;
}) {
  const { activity = acts, badges, unread = 3 } = opts;
  return vi.spyOn(api, "get").mockImplementation(async (path: string) => {
    if (path === "/api/v1/me/overview") {
      return { unread_messages: unread };
    }
    if (path === "/api/v1/me/hr") return { rows: [] };
    if (path === "/api/v1/me/badges") {
      if (badges instanceof Error) throw badges;
      return badges;
    }
    if (path === "/api/v1/site-activity") {
      if (activity instanceof Error) throw activity;
      return activity;
    }
    throw new Error(`unexpected ${path}`);
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("通知中心的全站动态", () => {
  it("数组响应能出计数卡，卡下方列出动态正文", async () => {
    const get = mockApi({ badges: { tickets: 0, staff: null } });
    render(await NotificationsPage());
    expect(get).toHaveBeenCalledWith("/api/v1/site-activity");
    const cards = screen.getAllByText(zhCN.notifications.activityCard);
    expect(cards.length).toBe(2); // 计数卡 + 列表标题
    expect(screen.getByRole("link", { name: /全站动态/ }))
      .toHaveAttribute("href", "#site-activity");
    expect(screen.getByText("「测试」期评选已揭晓")).toBeInTheDocument();
    expect(screen.getByText("bic 上传了字幕「测试字幕」"))
      .toBeInTheDocument();
  });

  it("动态流取数失败时不演空卡", async () => {
    mockApi({
      activity: new Error("down"),
      badges: { tickets: 0, staff: null },
    });
    render(await NotificationsPage());
    expect(screen.queryByText(zhCN.notifications.activityCard))
      .not.toBeInTheDocument();
  });
});

describe("管理组来信卡（IA v2.3：按身份、同源角标）", () => {
  it("会员：卡名「我的工单」、数 badges.tickets、指向 /contactstaff", async () => {
    mockApi({ badges: { tickets: 2, staff: null } });
    render(await NotificationsPage());
    const card = screen.getByRole("link", { name: /我的工单/ });
    expect(card).toHaveAttribute("href", "/contactstaff");
    expect(card.textContent).toContain("2");
    // 不再出现员工侧的「管理组信箱」卡
    expect(screen.queryByText(zhCN.notifications.staffCard))
      .not.toBeInTheDocument();
  });

  it("员工：卡名「管理组信箱」、数 badges.staff.staffbox、指向 /staffbox", async () => {
    mockApi({ badges: { tickets: 0, staff: { staffbox: 5, alerts: 0 } } });
    render(await NotificationsPage());
    const card = screen.getByRole("link", { name: /管理组信箱/ });
    expect(card).toHaveAttribute("href", "/staffbox");
    expect(card.textContent).toContain("5");
  });

  it("卡上的数是真待办：计入「待处理」总数（私信 3 + 工单 2 = 5）", async () => {
    mockApi({ badges: { tickets: 2, staff: null } });
    render(await NotificationsPage());
    expect(screen.getByText("你有 5 条待处理消息")).toBeInTheDocument();
  });

  it("不再请求 /messages/staff（那对会员是群发公告，且与私信卡重复计数）", async () => {
    const get = mockApi({ badges: { tickets: 0, staff: null } });
    render(await NotificationsPage());
    const paths = get.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(paths).not.toContain("/api/v1/messages/staff");
  });

  it("badges 取不到时不演 0：卡不渲染，其余照常", async () => {
    mockApi({ badges: new Error("down") });
    render(await NotificationsPage());
    expect(screen.queryByText(/我的工单/)).not.toBeInTheDocument();
    expect(screen.queryByText(/管理组信箱/)).not.toBeInTheDocument();
    expect(screen.getByText("你有 3 条待处理消息")).toBeInTheDocument();
  });
});
