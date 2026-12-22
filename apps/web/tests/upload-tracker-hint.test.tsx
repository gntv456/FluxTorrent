import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { UploadTrackerHint } from "@/components/upload-tracker-hint";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";

/** 发布页「制种提示」：展示本人 Tracker（含 passkey）并可一键复制。 */

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function envelope(data: unknown) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "application/json" },
    json: async () => ({ code: 0, message: "ok", data, request_id: "t" }),
  } as unknown as Response;
}

function mount() {
  return render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <UploadTrackerHint />
    </LocaleProvider>,
  );
}

describe("发布页 Tracker 提示", () => {
  it("取到本人 announce 后展示，点击复制写入剪贴板", async () => {
    const url = "https://t.example/announce/abc123";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => envelope({ announce: url, fallbacks: [] })),
    );
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    mount();
    expect(await screen.findByText(url)).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: zhCN.upload.trackerCopy }),
    );
    expect(writeText).toHaveBeenCalledWith(url);
    expect(await screen.findByText(zhCN.ui.copied)).toBeTruthy();
  });

  it("接口失败时不渲染提示条（不阻断发布表单）", async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error("network down");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const { container } = mount();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    expect(container.querySelector(".up-tracker")).toBeNull();
  });
});
