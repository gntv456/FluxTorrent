import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FunBox, type FunItem } from "@/components/fun-box";
import { zhCN as dict } from "@/i18n/zh-CN";

const api = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(),
}));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(), api,
}));

const t = dict.funbox;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const latest: FunItem = {
  id: 7, title: "今日趣闻", body: null, username: "alice",
  added: "2026-12-29T05:00:00Z", status: "normal",
  fun_votes: 1, dull_votes: 2, my_vote: null, can_moderate: true,
};
const earlier = { ...latest, id: 3, title: "昨日趣闻" };

beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue([latest, earlier]);
});
afterEach(() => { vi.useRealTimers(); });

describe("趣味盒加载与写入", () => {
  it("失败提示不会自行消失，重试成功才给空态，初始和空态都没有更多按钮", async () => {
    vi.useFakeTimers();
    api.get.mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([]);
    await act(async () => {
      render(<FunBox embedded />);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByRole("alert")).toHaveTextContent(dict.common.loadFailed);
    expect(screen.queryByText(t.empty)).toBeNull();
    expect(screen.queryByRole("button", { name: /更多/ })).toBeNull();
    await act(async () => { fireEvent.click(button(dict.common.retry)); });
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(screen.getByText(t.empty)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /更多/ })).toBeNull();
  });

  it("加载中和只有一条时不显示空历史入口", async () => {
    api.get.mockResolvedValueOnce([latest]);
    render(<FunBox embedded />);
    expect(screen.getByRole("status")).toHaveTextContent(dict.common.loading);
    expect(screen.queryByRole("button", { name: /更多/ })).toBeNull();
    expect(await screen.findByText(latest.title)).toBeVisible();
    expect(screen.queryByRole("button", { name: /更多/ })).toBeNull();
  });

  it("投票成功并等待读回期间锁住写操作，读回失败只重试列表", async () => {
    let fail!: () => void;
    const stale = new Promise((_, reject) => {
      fail = () => reject(new Error("offline"));
    });
    api.get.mockResolvedValueOnce([latest, earlier])
      .mockReturnValueOnce(stale)
      .mockResolvedValueOnce([{ ...latest, my_vote: "fun", fun_votes: 2 }]);
    render(<FunBox embedded />);
    await screen.findByText(latest.title);
    const more = button(/更多/);
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    const vote = button(/好笑/);
    await act(async () => { fireEvent.click(vote); });
    expect(vote).toBeDisabled();
    expect(button(t.publish)).toBeDisabled();
    const history = within(screen.getByRole("list"));
    expect(history.getByRole("button", { name: t.ban })).toBeDisabled();
    fireEvent.click(vote);
    await act(async () => { fail(); });
    expect(screen.getByRole("alert")).toHaveTextContent(dict.common.loadFailed);
    await act(async () => { fireEvent.click(button(dict.common.retry)); });
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith("/api/v1/fun/items/vote", {
      fun_id: 7, vote: "fun",
    });
    expect(screen.getByText(/😂 2/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /好笑/ })).toBeNull();
  });

  it("删除失败保留确认框，再次确认成功后只显示剩余内容", async () => {
    api.del.mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({});
    api.get.mockResolvedValueOnce([latest, earlier])
      .mockResolvedValueOnce([earlier]);
    render(<FunBox embedded />);
    await screen.findByText(latest.title);
    fireEvent.click(button(t.delete));
    const dialog = screen.getByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", {
      name: dict.ui.confirmDelete,
    });
    await act(async () => { fireEvent.click(confirm); });
    expect(within(dialog).getByRole("alert"))
      .toHaveTextContent(dict.common.networkError);
    expect(screen.getByText(latest.title)).toBeVisible();
    await act(async () => { fireEvent.click(confirm); });
    expect(dialog).not.toBeInTheDocument();
    expect(screen.getByText(earlier.title)).toBeVisible();
    expect(screen.queryByText(latest.title)).toBeNull();
    expect(screen.queryByRole("button", { name: /更多/ })).toBeNull();
  });
});
