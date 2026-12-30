import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { RecentViewTracker } from "@/components/recent-view-tracker";
import { RecentViewsStrip } from "@/components/recent-views-strip";
import {
  clearRecentViews,
  pushRecentView,
  readRecentViews,
} from "@/lib/recent-views";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("最近浏览的会员边界", () => {
  it("登录切换、清空及再次登录只影响本人，不沿用旧的无主记录", () => {
    const legacy = "flux-recent-views";
    localStorage.setItem(legacy, JSON.stringify([
      { id: 2, name: "旧浏览记录", at: 123 },
    ]));
    const { rerender } = render(
      <RecentViewTracker userId={91} torrentId={7} name="待审资源" />,
    );
    expect(localStorage.getItem(legacy)).toBeNull();
    rerender(<RecentViewsStrip userId={91} />);
    expect(screen.getByRole("link", { name: /待审资源/ }))
      .toHaveAttribute("href", "/torrent/7");
    expect(screen.queryByText("旧浏览记录")).toBeNull();
    rerender(<RecentViewsStrip userId={undefined} />);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<RecentViewsStrip userId={92} />);
    expect(screen.queryByRole("link")).toBeNull();
    rerender(<RecentViewTracker userId={92} torrentId={8} name="公开资源" />);
    rerender(<RecentViewsStrip userId={92} />);
    expect(screen.queryByText("待审资源")).toBeNull();
    expect(screen.getByText("公开资源")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "清空" }));
    expect(screen.queryByRole("link")).toBeNull();
    expect(readRecentViews(92)).toEqual([]);
    rerender(<RecentViewsStrip userId={91} />);
    expect(screen.getByText("待审资源")).toBeVisible();
  });

  it("账号未识别时不读写或清空存储", () => {
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    for (const id of [undefined, null, 0, -1, 1.5, NaN, Infinity]) {
      pushRecentView(id, 42, "资源");
      expect(readRecentViews(id)).toEqual([]);
      clearRecentViews(id);
    }
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("同一个资源切换会员时重新记录，其他标签页清空后不保留标题", () => {
    const tracker = (id: number) => (
      <RecentViewTracker userId={id} torrentId={9} name="资源" />
    );
    const { rerender } = render(tracker(91));
    rerender(tracker(92));
    rerender(<RecentViewsStrip userId={92} />);
    expect(screen.getByText("资源")).toBeVisible();
    clearRecentViews(92);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", {
        key: "flux-recent-views:92",
      }));
    });
    expect(screen.queryByRole("link")).toBeNull();
    expect(readRecentViews(91)).toHaveLength(1);
  });
});
