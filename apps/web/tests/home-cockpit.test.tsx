import type { ComponentProps } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { homeMeSummary } from "@/app/(main)/_parts/home-me-summary";
import { HomeCockpit } from "@/components/home-cockpit";
import type { HomeData } from "@/components/home-data";
import { zhCN } from "@/i18n/zh-CN";

const home: HomeData = {
  attendance: {
    month: "2026-12", calendar: [], checked_today: false,
    streak: 3, total_days: 17,
    first_reward: 500, today_reward: 18,
  },
  site_data: {
    users: 100, torrents: 0, peers: 0, seeders: 0, leechers: 0, warned: 32,
    banned: 0, unverified: 0, total_upload: 0, total_download: 0, total_size: 0,
  },
  resource_stats: { today: 0, avg7: 0, total30: 0, series: [] },
  friend_links: [], lucky_draw: [], news: [],
};

function cockpit(overrides: Partial<ComponentProps<typeof HomeCockpit>> = {}) {
  return (
    <HomeCockpit
      home={home}
      me={homeMeSummary({ uploaded: 1, downloaded: 5 }, "zh-CN")}
      threshold={0.4}
      currency="星币"
      brand="测试站"
      checkin={vi.fn()}
      checkinBusy={false}
      checkinMsg={null}
      onOpenCalendar={vi.fn()}
      onReopenOnboarding={vi.fn()}
      {...overrides}
    />
  );
}

describe("首页驾驶舱", () => {
  it("分享率低不等于 H&R 有问题，缺失数据不标为安全或冒充 0", () => {
    const { container } = render(cockpit());
    expect(container.querySelector('a[href="/account-health"]'))
      .toHaveTextContent("分享率0.20关注");
    expect(container.querySelector('a[href="/myhr"]'))
      .toHaveTextContent(/^H&R 待处理—$/);
    expect(container.querySelector('a[href="/my/torrentlist"]'))
      .toHaveTextContent(/^正在做种—$/);
    expect(container.querySelector('a[href="/me/sparks"]'))
      .toHaveTextContent("星币");
  });

  it("H&R 告警和分享率分别反映个人状态，分享率未设阈值不显示安全承诺", () => {
    const { container } = render(cockpit({
      threshold: null,
      me: homeMeSummary({
        uploaded: 5, downloaded: 1, hr_unresolved: 2, seeding: 0,
      }, "zh-CN"),
    }));
    expect(container.querySelector('a[href="/account-health"]'))
      .toHaveTextContent(/^分享率5.00$/);
    expect(container.querySelector('a[href="/myhr"]'))
      .toHaveTextContent("H&R 待处理2关注");
    expect(container.querySelector('a[href="/my/torrentlist"]'))
      .toHaveTextContent(/^正在做种0$/);
  });

  it("只预告当日实得和站点货币；关闭签到后不再显示日历、奖励和消息", () => {
    const { container, rerender } = render(cockpit());
    expect(container).toHaveTextContent("今日 +18 星币");
    expect(container).not.toHaveTextContent("+500");
    rerender(cockpit({ attendanceEnabled: false, checkinMsg: "不应出现" }));
    expect(container).not.toHaveTextContent(/签到|日历|不应出现/);
  });

  it("已签可查看日历，旧接口无当日预估时不承诺首次奖励", () => {
    const onOpenCalendar = vi.fn();
    const view = (checked_today: boolean) => cockpit({
      onOpenCalendar,
      home: { ...home, attendance: {
        ...home.attendance, checked_today, today_reward: undefined,
      } },
    });
    const { container, rerender } = render(view(false));
    expect(container).not.toHaveTextContent("+500");
    rerender(view(true));
    fireEvent.click(screen.getByRole("button", {
      name: new RegExp(zhCN.uxOpt.viewCalendar),
    }));
    expect(onOpenCalendar).toHaveBeenCalledOnce();
  });
});
