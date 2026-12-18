/** 签到页规则卡渲染（2026-11-10）：/attendance 透出的 rules 必须落成可见文案——
 *  里程碑行按日排序、下一档高亮、封顶与断签说明齐全。线上报障起因就是
 *  「连签 27 天每天 8 魔力，用户不知道 10/20/30 天有加送」。 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

// api.get 按调用路径返回：/attendance 带规则数据
vi.mock("@/lib/api-client", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url.includes("/attendance/calendar")) {
        return {
          ym: "2026-11",
          days: Array.from({ length: 30 }, (_, i) => ({
            date: `2026-11-${String(i + 1).padStart(2, "0")}`,
            done: i < 10,
            reward: 8,
          })),
        };
      }
      return {
        checked_today: true,
        streak: 27,
        recent: [],
        makeup_cards: 0,
        rules: {
          first: 15,
          streak: 8,
          daily_cap: 1000,
          milestones: [
            [10, 200],
            [20, 500],
            [30, 1000],
          ],
          cycle_days: 30,
          cycle_pos: 27,
          next_milestone_in_cycle: 30,
        },
      };
    }),
    post: vi.fn(),
  },
}));
vi.mock("@/i18n/client", () => ({
  useI18n: () => ({
    dict: {
      my: { checkinOk: "+{reward}", checkinBusy: "…" },
      home2: {
        streak: "连续签到",
        totalDays: "累计签到",
        attended: "今日已签到",
        checkinNow: "立即签到",
        checkinFail: "失败",
        rulesTitle: "签到规则",
        rulesFirst: "首次签到 +{n} 魔力",
        rulesDaily: "每日签到 +{n} 魔力",
        rulesMilestone: "连签 {day} 天当日加送 +{bonus}（当日合计 {total}）",
        rulesCap: "单日封顶 {n} 魔力",
        rulesBreak: "中断后连签重新计算",
        rulesNextBadge: "下一档 {day} 天",
        rulesCycle:
          "周期制：连签满 {cycle} 天后次日从第 1 天重新计算（当前周期第 {pos} 天）",
        yearMonth: "{y}年{m}月",
        // CheckinHero（签到页重排版 c15e96f8）读的键——缺任一个就
        // undefined.replace 崩掉整页，规则卡用例全部连坐。值取自 zh-CN。
        attendanceTitle: "签到得魔力",
        heroTodayTitle: "今日签到可得",
        heroDay: "本周期第 {pos} 天",
        heroNextMs: "下一档 · {day} 天 · +{bonus}",
        heroTotalLine: "连签 {streak} 天 · 累计 {total} 天",
        heroMsNow: "当前 {pos} 天",
        heroCardNote: "补签卡 {cards} 张 · 漏签可补近 30 天",
        heroMsTitle: "里程碑加送（每周期循环）",
        heroMsHit: "已过",
      },
      alm: {
        note: "",
        calTitle: "{y}-{m}",
        // 签到页重排版（c15e96f8）在详情形读 detailTitle——缺键会
        // undefined.replace 崩掉整个页面，规则卡用例全部连坐
        detailTitle: "{date} · 黄历",
        weekHead: ["一", "二", "三", "四", "五", "六", "日"],
        signed: "已签",
        today: "今天",
        termOrFest: "节气",
      },
      attResub2: {
        btn: "补签",
        prompt: "补签日期",
        note: "消耗补签卡",
        ok: "补签成功",
        holdSuffix: "（持有 {n} 张）",
      },
    },
    currency: "魔力",
  }),
}));
// 万年历 dynamic 包不进 jsdom 测试——占位即可
vi.mock("next/dynamic", () => ({
  default: () =>
    function Placeholder() {
      return null;
    },
}));

import { CheckinPage } from "@/components/attendance/checkin-page";

describe("签到页规则卡", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  // 规则卡自 2026-11-20 重排版（c15e96f8）：里程碑从逐行文字改成链条
  // ——每档一个 <li>（天数 + 加送额 + 徽标），已过档 .is-hit、下一档
  // .is-next；首次/每日/封顶三条并成一行脚注。业务意图不变（「连签
  // 27 天每天 8 魔力，用户不知道 10/20/30 天有加送」），断言按新结构写。
  const chainItems = () =>
    [...document.querySelectorAll(".ck-rules__chain > li")];
  const renderReady = async () => {
    render(<CheckinPage />);
    await waitFor(() =>
      expect(chainItems().length).toBeGreaterThan(0),
    );
  };
  it("渲染每日/首次/里程碑/封顶规则：三档加送额 + 脚注齐全", async () => {
    await renderReady();
    // 链条按日升序：10 / 20 / 30，各自加送额可见
    const items = chainItems();
    expect(items.map((li) => li.querySelector("b")?.textContent)).toEqual([
      "10",
      "20",
      "30",
    ]);
    const amounts = items.map((li) =>
      li.querySelector("span")?.textContent?.replace(/\s+/g, " ").trim(),
    );
    expect(amounts).toEqual(["+200 魔力", "+500 魔力", "+1000 魔力"]);
    const notes = [
      ...document.querySelectorAll(".ck-rules__note"),
    ].map((p) => p.textContent?.replace(/\s+/g, " ").trim());
    expect(notes).toContain("首次签到 +15 魔力 · 每日签到 +8 魔力 · 单日封顶 1000 魔力");
    expect(notes).toContain("中断后连签重新计算");
  });
  it("streak=27 时唯一高亮下一档=30天", async () => {
    await renderReady();
    const next = document.querySelectorAll(".ck-rules__chain > li.is-next");
    expect(next).toHaveLength(1);
    expect(next[0].querySelector("b")?.textContent).toBe("30");
    expect(next[0].querySelector("small")?.textContent).toBe("下一档 30 天");
    // 10/20 已过：实心已过档，不标下一档
    expect(screen.queryByText("下一档 10 天")).toBeNull();
    expect(screen.queryByText("下一档 20 天")).toBeNull();
    expect(
      document.querySelectorAll(".ck-rules__chain > li.is-hit"),
    ).toHaveLength(2);
    // 标题带周期位置
    expect(document.querySelector(".ck-rules__pos")?.textContent).toBe(
      "当前 27 天",
    );
  });
  it("周期制：渲染周期说明行", async () => {
    await renderReady();
    expect(
      screen.getByText(/连签满 30 天后次日从第 1 天重新计算/),
    ).toBeTruthy();
    expect(screen.getByText(/当前周期第 27 天/)).toBeTruthy();
  });
  it("满周期者（streak=63→位置3）高亮的是下一周期第 10 天", async () => {
    // 动态改 mock：cycle_pos=3, next=10（后端口径），前端必须高亮 10 而非 30
    const { api } = await import("@/lib/api-client");
    (api.get as ReturnType<typeof vi.fn>).mockImplementation(
      async (url: string) => {
        if (url.includes("/attendance/calendar")) {
          return { ym: "2026-11", days: [] };
        }
        return {
          checked_today: true,
          streak: 63,
          recent: [],
          makeup_cards: 0,
          rules: {
            first: 15,
            streak: 8,
            daily_cap: 1000,
            milestones: [
              [10, 200],
              [20, 500],
              [30, 1000],
            ],
            cycle_days: 30,
            cycle_pos: 3,
            next_milestone_in_cycle: 10,
          },
        };
      },
    );
    await renderReady();
    const next = document.querySelectorAll(".ck-rules__chain > li.is-next");
    expect(next).toHaveLength(1);
    expect(next[0].querySelector("b")?.textContent).toBe("10");
    expect(screen.getByText(/当前周期第 3 天/)).toBeTruthy();
  });
});
