import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DownloadButton } from "@/components/download-button";
import { TorrentActionBarMount } from "@/components/torrent-actionbar-mount";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/**
 * 付费下载必须先确认（2026-12-12 体检 P0）。
 *
 * 现象：列表行有确认弹窗，但**详情页下载钮**点了直接扣费，**移动吸底条**
 * 连价格都不显示——同一个动作三处口径不一，手机上点一下魔力就没了。
 * 本文件钉住：真会扣费（price>0 且未购、非本人）时先弹「本次下载将扣 N」，
 * 确认后才发请求；免费 / 已购 / 自己的种子不弹。
 *
 * 负控：把 DownloadButton 的 onClick 改回直接 `download`，第 1、2 条必红；
 * 把 TorrentActionBarMount 的 onDownload 改回直接 `download`，第 4、5 条必红。
 */

function blobOk(): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async () =>
    ({
      ok: true,
      status: 200,
      headers: new Headers({
        "content-type": "application/x-bittorrent",
      }),
      arrayBuffer: async () => new ArrayBuffer(8),
      json: async () => ({}),
    }) as unknown as Response,
  );
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  // jsdom 没有 createObjectURL；下载成功路径会用到。
  // 只在原生 URL 上补这两个方法——不要整个替换 URL（构造函数一旦变成
  // 普通对象，别处 `new URL(...)` 会炸，表现成「fetch 一次都没调用」）。
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(() => "blob:mock"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderBtn(props: Partial<Parameters<typeof DownloadButton>[0]>) {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <DownloadButton torrentId={7} name="t" showMagnet={false} {...props} />
    </LocaleProvider>,
  );
}

describe("详情页下载钮：付费先确认", () => {
  it("付费且未购 → 点下载不发请求，先弹确认", async () => {
    const fn = blobOk();
    renderBtn({ price: 50 });
    await userEvent.click(screen.getByRole("button", { name: /下载/ }));
    await screen.findByText(/本次下载将扣 50/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("确认后才发下载请求", async () => {
    const fn = blobOk();
    renderBtn({ price: 50 });
    await userEvent.click(screen.getByRole("button", { name: /下载/ }));
    await screen.findByText(/本次下载将扣 50/);
    // ConfirmDialog 渲染为 alertdialog（需用户立即响应的确认）
    const dialog = screen.getByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: /下载/ });
    await userEvent.click(confirm);
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    expect(String(fn.mock.calls[0][0])).toMatch(
      /\/torrents\/7\/download\?expected_price=50$/,
    );
  });

  it.each([
    ["免费", { price: 0 }],
    ["已购", { price: 50, purchased: true }],
    ["本人的种子", { price: 50, isOwner: true }],
  ])("%s → 直接下载，不弹确认", async (_label, props) => {
    const fn = blobOk();
    renderBtn(props);
    await userEvent.click(screen.getByRole("button", { name: /下载/ }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/本次下载将扣/)).toBeNull();
    expect(String(fn.mock.calls[0][0])).toMatch(/\?expected_price=0$/);
  });
});

describe("移动吸底条：显示价格 + 先确认", () => {
  const labels = { fav: "☆", copy: "⧉", download: "⬇" };
  function renderBar(
    props: Partial<Parameters<typeof TorrentActionBarMount>[0]>,
  ) {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation((q: string) => ({
        matches: q === "(max-width: 767px)",
        media: q,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      })) as never,
    );
    return render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        <TorrentActionBarMount
          torrentId={7}
          name="t"
          labels={labels}
          {...props}
        />
      </LocaleProvider>,
    );
  }

  it("付费未购 → 按钮上显示价格，点击先弹确认、不发请求", async () => {
    const fn = blobOk();
    renderBar({ price: 50 });
    const btn = await screen.findByRole("button", { name: /⬇.*50/ });
    expect(fn).not.toHaveBeenCalled();
    await userEvent.click(btn);
    await screen.findByText(/本次下载将扣 50/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("确认后才发请求", async () => {
    const fn = blobOk();
    renderBar({ price: 50 });
    await userEvent.click(await screen.findByRole("button", { name: /⬇/ }));
    await screen.findByText(/本次下载将扣 50/);
    const confirm = within(screen.getByRole("alertdialog")).getByRole(
      "button",
      { name: /下载/ },
    );
    await userEvent.click(confirm);
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
  });

  it("已购 → 不显示价格、不弹确认", async () => {
    const fn = blobOk();
    renderBar({ price: 50, purchased: true });
    await userEvent.click(await screen.findByRole("button", { name: "⬇" }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/本次下载将扣/)).toBeNull();
  });
});
