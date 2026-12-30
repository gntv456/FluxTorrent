import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomeNewsPanel } from "@/components/home-news-panel";
import { LuckyDrawPanel } from "@/components/home-panels";
import { MobileNewsTop } from "@/components/mobile-home-news-top";
import { zhCN as dict } from "@/i18n/zh-CN";

const headline = {
  id: 12, title: "规则更新", body: "<p>H&amp;R</p><p>请及时保种</p>",
  badge: "重要", date: "12-29",
};
const earlier = { ...headline, id: 7, title: "站点维护", date: "12-22" };

describe("首页公告", () => {
  it("没有公告时不渲染空海报，单条公告可直接打开且没有空的折叠按钮", () => {
    const open = vi.fn();
    const { container, rerender } = render(
      <HomeNewsPanel items={[]} onOpen={open} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<MobileNewsTop news={[headline]} onOpen={open} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /规则更新/ }));
    expect(open).toHaveBeenCalledWith(12);
  });

  it("移动端展开后能逐条阅读，关闭正文时原按钮仍可获得焦点", () => {
    const open = vi.fn();
    render(<MobileNewsTop news={[headline, earlier]} onOpen={open} />);
    const toggle = screen.getByRole("button", { name: dict.review.allNews });
    expect(screen.queryByText(/站点维护/)).toBeNull();
    fireEvent.click(toggle);
    const entry = screen.getByRole("button", { name: /站点维护/ });
    fireEvent.click(entry);
    expect(open).toHaveBeenCalledWith(7);
    expect(entry).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(toggle);
    expect(entry).not.toBeInTheDocument();
  });

  it("桌面富文本摘要保留段落间隔且短文不冒充截断，历史公告指向正确 id", () => {
    const open = vi.fn();
    render(<HomeNewsPanel items={[headline, earlier]} onOpen={open} />);
    expect(screen.getByText("H&R 请及时保种")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: dict.home2.viewNews }));
    fireEvent.click(screen.getByRole("button", { name: /站点维护/ }));
    expect(open.mock.calls).toEqual([[12], [7]]);
  });
});

it("转盘播报按实得展示物品或站点货币，过滤旧版混合流水，入口直达转盘", () => {
  const t = dict.home2;
  render(
    <LuckyDrawPanel
      items={[
        { user: "中奖者", kind: "magic", amount: 200 },
        { user: "物品奖", kind: "item", amount: 0, prize: "补签卡" },
        { user: "购票者", kind: "game", amount: -100 },
        { user: "投票者", kind: "vote", amount: 10 },
      ]}
      title={t.luckyTitle}
      goDraw={t.goDraw}
      got={t.got}
      sparkLabel="星币"
      empty={t.luckyEmpty}
    />,
  );
  expect(screen.getByRole("link", { name: t.goDraw }))
    .toHaveAttribute("href", "/games/wheel");
  const list = screen.getByRole("list");
  expect(list).toHaveTextContent("中奖者 获得 星币 200");
  expect(list).toHaveTextContent("物品奖 获得 补签卡");
  expect(list).not.toHaveTextContent(/购票者|投票者|星币 0/);
});
