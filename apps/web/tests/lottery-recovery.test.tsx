import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api-client";
import { zhCN as dict } from "@/i18n/zh-CN";
import LotteryPage from "@/app/(main)/games/lottery/_inner";

vi.mock("@/lib/api-client", async (actual) => ({
  ...await actual<typeof import("@/lib/api-client")>(),
  api: { get: vi.fn(), post: vi.fn() },
}));
const row = {
  code: "A1", title: "站庆", status: "open", joined: false, ticketPrice: 0,
};
const detail = { ...row, participants: 1, prizes: [], winners: [] };
const post = vi.mocked(api.post);
const get = vi.mocked(api.get);
const t = dict.lottery;
const button = (name: string) => screen.getByRole("button", { name });
const clickRow = async () => fireEvent.click(await screen.findByText("站庆"));
beforeEach(() => { vi.resetAllMocks(); });

it("列表失败、报名后详情读取失败都能重试，不重复报名", async () => {
  const joined = { ...detail, joined: true };
  get.mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce(detail)
    .mockResolvedValueOnce({ rows: [joined] })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(joined);
  post.mockResolvedValue({ joined: true });
  render(<LotteryPage />);
  await screen.findByRole("alert");
  fireEvent.click(button(dict.common.retry));
  await clickRow();
  fireEvent.click(await screen.findByRole("button", { name: t.joinFree }));
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByRole("alert")).toBeVisible();
  fireEvent.click(button(dict.common.retry));
  expect(await within(dialog).findByRole("button", { name: t.joined }))
    .toBeDisabled();
  expect(post).toHaveBeenCalledExactlyOnceWith(
    "/api/v1/games/lottery/A1/join", { client_uuid: expect.any(String) },
  );
  fireEvent.click(button(dict.review.ariaClose));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("弹窗打开后焦点落卡内，关闭后归还触发元素", async () => {
  get.mockResolvedValueOnce({ rows: [row] })
    .mockResolvedValueOnce(detail);
  render(<LotteryPage />);
  const other = document.createElement("button");
  document.body.appendChild(other);
  Object.defineProperty(HTMLElement.prototype, "offsetParent", {
    configurable: true,
    get() {
      return this.isConnected ? document.body : null;
    },
  });
  other.focus();
  await clickRow();
  const dialog = await screen.findByRole("dialog");
  expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent.click(button(dict.review.ariaClose));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(other).toBe(document.activeElement);
  other.remove();
});

it("关闭后慢详情响应不重开弹窗，也不覆盖后打开的活动", async () => {
  let resolve!: (r: unknown) => void;
  const rowB = { ...row, code: "B", title: "年末" };
  get.mockResolvedValueOnce({ rows: [row, rowB] })
    .mockReturnValueOnce(new Promise(done => { resolve = done; }))
    .mockResolvedValueOnce({ ...detail, ...rowB, intro: "第二个活动" });
  render(<LotteryPage />);
  await clickRow();
  fireEvent.click(button(dict.review.ariaClose));
  fireEvent.click(screen.getByText(rowB.title));
  await screen.findByText("第二个活动");
  await act(async () => { resolve(detail); });
  expect(screen.getByRole("dialog", { name: rowB.title })).toBeVisible();
});

it("驳回后按字段回填；失败保留草稿，允许改正后再交", async () => {
  const prize = {
    id: 3, name: "奖牌", quantity: 1,
    rewardConfig: {
      fields: [{ key: "name", label: "昵称", required: true }],
    },
  };
  const winner = {
    prizeName: "奖牌", rewardKind: "custom", winnerId: 2,
    submission: { name: "old" }, claimStatus: "rejected",
  };
  get.mockResolvedValueOnce({ rows: [{ ...row, status: "drawn" }] })
    .mockResolvedValueOnce({
      ...detail, status: "drawn", prizes: [prize], myPrize: winner,
    });
  post.mockRejectedValueOnce(new Error("offline"));
  render(<LotteryPage />);
  fireEvent.click(button(t.tabEnded));
  await clickRow();
  const name = await screen.findByRole("textbox", { name: "昵称" });
  expect(name).toHaveValue("old");
  expect(screen.queryByText(t.claimSubmitted)).toBeNull();
  fireEvent.change(name, { target: { value: " Alice " } });
  fireEvent.click(button(t.claimResubmit));
  expect(await within(screen.getByRole("dialog")).findByRole("alert"))
    .toBeVisible();
  expect(name).toHaveValue(" Alice ");
  expect(post).toHaveBeenCalledExactlyOnceWith(
    "/api/v1/games/lottery/claim/2", { fields: { name: "Alice" } },
  );
});
