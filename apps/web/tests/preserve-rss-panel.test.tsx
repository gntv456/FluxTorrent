import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreserveRssPanel } from "@/components/preserve-rss-panel";
import { LocaleProvider } from "@/i18n/client";
import { zhCN } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";

const base = "https://tracker.example/api/v1/rss/";
const url = `${base}fxr_example?preserve=1&showrows=200`;
const copyLabel = zhCN.getrss.copy;

function setup() {
  const get = vi.spyOn(api, "get").mockResolvedValue({
    base,
    passkey: "tracker-only",
  });
  const post = vi.spyOn(api, "post")
    .mockResolvedValue({ token: "fxr_example" });
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(
    <LocaleProvider dict={zhCN} locale="zh-CN">
      <PreserveRssPanel />
    </LocaleProvider>,
  );
  return { get, post, writeText };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("preservation RSS", () => {
  it("creates a feed only on request and copies its URL", async () => {
    const { get, post, writeText } = setup();
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(zhCN.preserve.rssGenerate));
    expect(await screen.findByDisplayValue(url)).toBeTruthy();
    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith("/api/v1/rss/tokens", {
      name: "RSS · 保种区",
    });
    fireEvent.click(screen.getByRole("button", { name: copyLabel }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(url));
    expect(await screen.findByText(zhCN.getrss.copied)).toBeTruthy();
  });

  it("selects the link if clipboard access fails", async () => {
    const { writeText } = setup();
    writeText.mockRejectedValueOnce(new Error("denied"));
    fireEvent.click(screen.getByText(zhCN.preserve.rssGenerate));
    const field = await screen.findByDisplayValue<HTMLInputElement>(url);
    fireEvent.click(screen.getByRole("button", { name: copyLabel }));
    expect(await screen.findByText(zhCN.review.copyFailed)).toBeTruthy();
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, url.length]);
  });
});
