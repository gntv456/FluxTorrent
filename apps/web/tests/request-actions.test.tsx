import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import { api } from "@/lib/api-client";
import { zhCN } from "@/i18n/zh-CN";
import { RequestBoard } from "@/components/request-board";
import * as media from "@/lib/hooks/use-media";

vi.mock("@/components/ui/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const t = zhCN.requests;
const row = {
  id: 15, title: "已发布蓝光", status: 0, bounty: 25,
  created_at: "2026-12-03T00:00:00Z",
};

afterEach(() => { vi.restoreAllMocks(); });

function open(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(row.title)).toBeInTheDocument();
  const change = (value: string) => {
    fireEvent.change(dialog.getByRole("textbox"), { target: { value } });
  };
  return {
    change, submit: dialog.getByRole("button", { name }),
    cancel: dialog.getByRole("button", { name: zhCN.common.cancel }),
  };
}

describe.each([false, true])("求种（窄屏=%s）", (compact) => {
  async function mount() {
    vi.spyOn(media, "useIsCompact").mockReturnValue(compact);
    vi.spyOn(api, "get").mockResolvedValue([
      row, { ...row, title: "已撤种的应求", id: 16, status: 1 },
    ]);
    render(<RequestBoard initialFinished="all" initialSearch="" />);
    await screen.findByText(row.title);
    expect(screen.getByText(t.fulfilled)).toBeInTheDocument();
  }

  it("拒绝篡改金额；取消后清空，失败复用键，成功后换键", async () => {
    await mount();
    const post = vi.spyOn(api, "post")
      .mockRejectedValueOnce(new Error("响应丢失"))
      .mockResolvedValue({ bounty_total: 75 });
    const first = open(t.bidBtn);
    for (const value of ["-1.5", "1e3", "1000001", "0", "#42"]) {
      first.change(value);
      expect(screen.getByRole("textbox")).toHaveValue(value);
      expect(first.submit).toBeDisabled();
    }
    expect(post).not.toHaveBeenCalled();
    first.change("99");
    fireEvent.click(first.cancel);
    const next = open(t.bidBtn);
    expect(screen.getByRole("textbox")).toHaveValue("");
    next.change("50");
    fireEvent.click(next.submit);
    expect(next.cancel).toBeDisabled();
    fireEvent.click(next.submit);
    await waitFor(() => expect(next.submit).toBeEnabled());
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(next.submit);
    await waitFor(() => expect(next.submit).not.toBeInTheDocument());
    const key = (post.mock.calls[0][1] as { idempotency_key: string })
      .idempotency_key;
    expect(key).toMatch(/^web-bid-/);
    expect(post).toHaveBeenNthCalledWith(2, "/api/v1/requests/15/bid", {
      amount: 50, idempotency_key: key,
    });
    const again = open(t.bidBtn);
    again.change("50");
    fireEvent.click(again.submit);
    await waitFor(() => expect(again.submit).not.toBeInTheDocument());
    expect(post.mock.calls[2][1]).not.toEqual(post.mock.calls[0][1]);
  });

  it("不拼接 URL 中的数字，不截断或舍入不安全 ID", async () => {
    await mount();
    const post = vi.spyOn(api, "post").mockResolvedValue({});
    const dialog = open(t.fulfillBtn);
    for (const value of ["/torrent/81?p=2", "-8", "9007199254740993"]) {
      dialog.change(value);
      expect(dialog.submit).toBeDisabled();
    }
    dialog.change("81");
    fireEvent.click(dialog.submit);
    await waitFor(() => expect(dialog.submit).not.toBeInTheDocument());
    expect(post).toHaveBeenCalledWith("/api/v1/requests/fulfill", {
      request_id: 15, torrent_id: 81,
    });
  });
});

it("手机搜索空结果时可沿用关键词发求种", async () => {
  vi.spyOn(media, "useIsCompact").mockReturnValue(true);
  vi.spyOn(api, "get").mockResolvedValue([]);
  render(<RequestBoard initialFinished="all" initialSearch="纪录片" />);
  const empty = await screen.findByText(t.empty);
  expect(empty).toHaveTextContent(t.empty);
  expect(empty.closest("table")).toBeNull();
  expect(empty).not.toHaveTextContent(t.emptyGo);
  fireEvent.click(within(empty).getByRole("button"));
  expect(screen.getByLabelText(t.formTitle)).toHaveValue("纪录片");
});
