import { afterEach, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  BatchCheckbox, BatchCheckAll, TorrentBatchBar,
} from "@/components/torrent-batch";
import { api } from "@/lib/api-client";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

const path = "/api/v1/torrents/batch-download";
const name = zhCN.torrents.batchDownload;
const start = () => userEvent.click(screen.getByRole("button", { name }));
const confirm = async () => {
  const modal = await screen.findByRole("alertdialog");
  await userEvent.click(within(modal).getByRole("button", { name }));
};

function setup() {
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <TorrentBatchBar />
      <BatchCheckAll />
      <BatchCheckbox id={6} />
      <BatchCheckbox id={8} />
    </LocaleProvider>,
  );
  const [all, first, last] = screen.getAllByRole("checkbox");
  return { all, first, last };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("在询价时更改选择，旧报价失效；全选框同步显示部分选择", async () => {
  let finish!: (result: unknown) => void;
  const quote = vi.spyOn(api, "post").mockImplementationOnce(
    () => new Promise((resolve) => { finish = resolve; }),
  );
  const { all, first, last } = setup();
  await userEvent.click(first);
  expect(all).toBePartiallyChecked();
  await start();
  expect(quote).toHaveBeenCalledWith(path, { quote_ids: [6] });
  await userEvent.click(last);
  expect(all).toBeChecked();
  await act(async () => finish({ prices: { 6: 12 } }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByRole("button", { name })).toBeEnabled();
});

it("核对总价后再打包，保留跳过提示且下次选择清除旧提示", async () => {
  const prices = { 6: 12, 8: 15 };
  vi.spyOn(api, "post").mockResolvedValue({ prices });
  const zip = vi.spyOn(api, "postBlob").mockResolvedValue({
    skipped: 1, data: new ArrayBuffer(8),
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:test";
    static revokeObjectURL = vi.fn();
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const { all, first } = setup();
  await userEvent.click(all);
  await start();
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("27");
  expect(zip).not.toHaveBeenCalled();
  await confirm();
  expect(zip).toHaveBeenCalledWith(path, {
    ids: [6, 8], expected_prices: prices,
  });
  expect(all).not.toBeChecked();
  expect(screen.getByRole("status")).toHaveTextContent(/跳过 1/);
  await userEvent.click(first);
  expect(screen.queryByText(/跳过 1/)).toBeNull();
});

it("打包失败关闭旧报价，保留勾选，重试须重新核价", async () => {
  const quote = vi.spyOn(api, "post")
    .mockResolvedValueOnce({ prices: { 6: 12 } })
    .mockResolvedValueOnce({ prices: { 6: 13 } });
  vi.spyOn(api, "postBlob").mockRejectedValue(new Error("offline"));
  const { first } = setup();
  await userEvent.click(first);
  await start();
  await confirm();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(first).toBeChecked();
  expect(screen.getByRole("status")).toHaveTextContent(
    zhCN.common.networkError,
  );
  await start();
  expect(quote).toHaveBeenCalledTimes(2);
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("13");
});
