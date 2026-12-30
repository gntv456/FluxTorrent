import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HomeCockpit } from "@/components/home-cockpit";
import { OnboardingCard } from "@/components/onboarding-card";
import type { HomeData } from "@/components/home-data";
import { homeMeSummary } from "@/app/(main)/_parts/home-me-summary";
import { zhCN } from "@/i18n/zh-CN";

const u = zhCN.uxOpt;
const trigger = () => screen.getByRole("button", { name: u.onboardingTitle });
const title = () => screen.queryByRole("heading", { name: u.onboardingTitle });
const skip = () => screen.getByRole("button", { name: u.onboardingSkip });

function Guide({ id }: { id: number | null }) {
  const [signal, setSignal] = useState(0);
  const me = homeMeSummary(id == null ? null : { id }, "zh-CN");
  return (
    <>
      <HomeCockpit
        me={me}
        home={{} as HomeData}
        brand="测试站"
        currency="星币"
        attendanceEnabled={false}
        checkin={vi.fn()}
        checkinBusy={false}
        checkinMsg={null}
        onOpenCalendar={vi.fn()}
        onReopenOnboarding={() => setSignal(n => n + 1)}
      />
      <OnboardingCard me={me} openSignal={signal} />
    </>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("新手任务引导", () => {
  it("不自动抢焦点，显式打开和重复打开均滚到标题；跳过回焦入口", async () => {
    const user = userEvent.setup();
    render(<Guide id={10} />);
    const heading = screen.getByRole("heading", { name: u.onboardingTitle });
    expect(heading).not.toHaveFocus();
    heading.scrollIntoView = vi.fn();
    trigger().focus();
    await user.keyboard("{Enter}");
    expect(heading).toHaveFocus();
    await user.click(trigger());
    expect(heading.scrollIntoView).toHaveBeenCalledTimes(2);
    expect(heading).toHaveFocus();
    await user.tab();
    expect(skip()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(title()).toBeNull();
    expect(trigger()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(title()).toHaveFocus();
  });

  it("仅首个会员继承旧版跳过标记；更换会员不会沿用打开请求或勾选", async () => {
    const user = userEvent.setup();
    localStorage.setItem("flux-onboarding-skipped", "1");
    const { rerender } = render(<Guide id={null} />);
    expect(title()).toBeNull();
    rerender(<Guide id={10} />);
    expect(title()).toBeNull();
    await user.click(trigger());
    await user.click(screen.getAllByRole("checkbox")[0]);

    rerender(<Guide id={11} />);
    expect(title()).not.toHaveFocus();
    expect(screen.getAllByRole("checkbox")[0]).not.toBeChecked();
    rerender(<Guide id={10} />);
    expect(title()).toBeNull();
    await user.click(trigger());
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
  });

  it("全部完成不立即折叠，下次访问收起，重开仍可修改", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Guide id={12} />);
    for (const box of screen.getAllByRole("checkbox")) await user.click(box);
    expect(screen.getByRole("status")).toHaveTextContent("3 / 3");
    unmount();
    const next = render(<Guide id={12} />);
    expect(title()).toBeNull();
    await user.click(trigger());
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
    await user.click(screen.getAllByRole("checkbox")[1]);
    next.unmount();
    render(<Guide id={12} />);
    expect(screen.getByRole("status")).toHaveTextContent("2 / 3");
  });

  it("本地存储不可用时仍能跳过、重开并保留本次进度", async () => {
    const user = userEvent.setup();
    const blocked = () => { throw new Error("blocked"); };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    render(<Guide id={13} />);
    await user.click(screen.getAllByRole("checkbox")[2]);
    await user.click(skip());
    expect(title()).toBeNull();
    await user.click(trigger());
    expect(screen.getAllByRole("checkbox")[2]).toBeChecked();
  });
});
