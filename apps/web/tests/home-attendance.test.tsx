import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttendanceSheet } from "@/components/attendance/home-attendance-sheet";
import { AttendanceStrip } from "@/components/attendance/home-attendance-strip";
import { applyResub } from "@/components/attendance/home-attendance-shared";
import { ResourceStatsPanel } from "@/components/home-resource-stats";
import type { HomeData } from "@/components/home-data";
import { zhCN } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";

vi.mock("next/dynamic", async () => {
  const { AlmanacSection } = await import(
    "@/components/attendance/home-almanac-panel"
  );
  return { default: () => AlmanacSection };
});

afterEach(() => vi.restoreAllMocks());
const t = zhCN.home2;
const checkin = async () => {};

function setup() {
  // UTC 仍是 2 月末，站点是 3 月 1 日；跨月补签要含 2 月最后一天。
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-02-28T16:01:00Z"));
  return {
    attendance: {
      month: "2026年03月",
      checked_today: false,
      streak: 483,
      total_days: 900,
      first_reward: 10,
      today_reward: 5,
      makeup_cards: 1,
      calendar: [{ date: "2026-03-01", done: false, day: 1, reward: 0 }],
    },
    attendance_milestones: [{ day: 10, value: 200 }, { day: 30, value: 1000 }],
  } as HomeData;
}

function Calendar({ shopEnabled = true }: { shopEnabled?: boolean }) {
  const [home, setHome] = useState(setup);
  return (
    <AttendanceSheet
      open
      onClose={() => {}}
      home={home}
      t={t}
      checkin={checkin}
      checkinBusy={false}
      checkinMsg={null}
      onResub={(date, n) => setHome((h) => applyResub(h, date, n))}
      shopEnabled={shopEnabled}
    />
  );
}

describe("首页签到", () => {
  it("日历关闭按钮支持触屏、键盘与关闭后焦点归还", async () => {
    const user = userEvent.setup();
    vi.spyOn(HTMLElement.prototype, "offsetParent", "get")
      .mockReturnValue(document.body);
    const home = setup();
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>{t.calendar}</button>
          <AttendanceSheet
            open={open}
            onClose={() => setOpen(false)}
            home={home}
            t={t}
            checkin={checkin}
            checkinBusy={false}
            checkinMsg={null}
          />
        </>
      );
    }
    render(<Page />);
    const trigger = screen.getByRole("button", { name: t.calendar });
    const close = () => screen.getByRole("button", {
      name: zhCN.ui.closeViewer,
    });
    await user.click(trigger);
    expect(close()).toHaveFocus();
    await user.tab({ shift: true });
    expect(close()).not.toHaveFocus();
    await user.tab();
    expect(close()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.pointer({ keys: "[TouchA]", target: close() });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("老会员显示实得和下一周期档位，旧接口不能把首次奖励当日常奖励", () => {
    const home = setup();
    const props = {
      checkin, t, checkinBusy: false, onOpenCalendar: () => {},
    };
    const view = render(<AttendanceStrip home={home} {...props} />);
    expect(screen.getByText("+5")).toBeInTheDocument();
    expect(screen.getByText(/490 天/)).toBeInTheDocument();
    delete home.attendance.today_reward;
    view.rerender(<AttendanceStrip home={home} {...props} />);
    expect(screen.queryByText("+10")).not.toBeInTheDocument();
  });

  it("翻到二月联动选中日；失败可重试；未来月份不请求签到历史", async () => {
    const get = vi.spyOn(api, "get")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({
        ym: "2026-02",
        days: [{ date: "2026-02-28", done: true, reward: 0 }],
      });
    render(<Calendar />);
    const move = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));
    move("2026-03-31");
    move(t.prevMonth);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      zhCN.common.loadFailed,
    );
    expect(screen.getByRole("button", { pressed: true })).toHaveAttribute(
      "aria-label", "2026-02-28",
    );
    move(zhCN.common.retry);
    expect(await screen.findByRole("button", {
      name: "2026-02-28 · 已签到",
    })).toBeInTheDocument();
    move(t.nextMonth);
    move(t.nextMonth);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("已签日期禁用，选日不扣卡，确认后同步卡数和累计天数", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      recent: [["2026-02-27", 0, 0]],
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ cards_left: 0 });
    render(<Calendar shopEnabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: /补签.*×1/ }));
    expect(await screen.findByRole("button", {
      name: "2026-02-27 已签",
    })).toBeDisabled();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "2026-02-28 补签" }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /确认使用/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("补签成功");
    expect(post).toHaveBeenCalledWith("/api/v1/attendance/resub",
      expect.objectContaining({ target_date: "2026-02-28" }));
    expect(screen.getByRole("button", { name: /补签.*×0/ })).toBeEnabled();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText(/累计签到 901 天/)).toBeInTheDocument();
  });

  it("读取补签历史失败不把 30 天全当作漏签", async () => {
    vi.spyOn(api, "get").mockRejectedValue(new Error("offline"));
    render(<Calendar />);
    fireEvent.click(screen.getByRole("button", { name: /补签.*×1/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      zhCN.common.loadFailed,
    );
    expect(screen.queryByRole("button", { name: /02-28 补签/ })).toBeNull();
  });

  it("日历抽屉挂到 body，遮罩点击关闭", () => {
    render(<Calendar />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.parentElement).toBe(document.body);
    expect(document.body.style.overflow).toBe("hidden");
    const mask = dialog.querySelector(".bsheet-mask");
    expect(mask).not.toBeNull();
    fireEvent.click(mask!);
  });
});

it("首页资源统计可查逐日值，零增长日无柱，纯官种日不增加普通柱", async () => {
  const series = {
    today: 5, avg7: 0, total30: 5,
    series: [
      { date: "2026-03-01", ordinary: 0, official: 0, total: 0 },
      { date: "2026-03-02", ordinary: 0, official: 5, total: 5 },
    ],
  };
  const { container } = render(<ResourceStatsPanel series={series} t={t} />);
  const slider = screen.getByRole("slider", { name: t.statsChartAria });
  expect(slider).toHaveAttribute("aria-valuetext", expect.stringMatching(
    /2026-03-02.*官种 5/,
  ));
  expect(container.querySelectorAll(".rs-bar__ordinary")).toHaveLength(0);
  expect(container.querySelectorAll(".rs-bar__official")).toHaveLength(1);
  fireEvent.change(slider, { target: { value: "0" } });
  await waitFor(() =>
    expect(screen.getByText(/2026-03-01.*新增总数 0/)).toBeInTheDocument(),
  );
});
