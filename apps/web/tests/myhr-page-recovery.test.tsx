import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import MyHrPage from "@/app/(main)/myhr/page";
import { zhCN } from "@/i18n/zh-CN";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api-client", async (actual) => ({
  ...await actual<typeof import("@/lib/api-client")>(),
  api: { get },
}));
vi.mock("@/i18n/server", async () => {
  const { zhCN } = await import("@/i18n/zh-CN");
  return { getDict: async () => ({ dict: zhCN, locale: "zh-CN" }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/lib/hooks/use-media", () => ({ useIsCompact: () => false }));

const page = () => MyHrPage({ searchParams: Promise.resolve({}) });

it("H&R 读取失败不会解引用空价目，显示失败而非没有记录", async () => {
  get.mockRejectedValueOnce(new Error("offline"));
  render(await page());
  expect(screen.getByText(zhCN.readState.failTitle)).toBeVisible();
  expect(screen.queryByText(zhCN.myhr.empty)).toBeNull();
});

it("未返回免罪报价不显示免费按钮；明确的零价可用", async () => {
  const data = {
    rows: [{
      torrent_id: 8, torrent_name: "The Film", status: "violated",
      required_seconds: 3600, seeded_seconds: 0,
      deadline: "2026-12-01T16:00:00Z",
    }],
    total: 1,
  };
  get.mockResolvedValueOnce(data)
    .mockResolvedValueOnce({ ...data, pardon_price: 0 });
  const view = render(await page());
  expect(screen.getByText("The Film")).toBeVisible();
  expect(screen.queryByRole("button", { name: /0/ })).toBeNull();
  view.rerender(await page());
  expect(screen.getByRole("button", { name: /0/ })).toBeEnabled();
});
