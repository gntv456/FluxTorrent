import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import { api } from "@/lib/api-client";
import { zhCN } from "@/i18n/zh-CN";
import * as media from "@/lib/hooks/use-media";
import MyHrPage from "@/app/(main)/myhr/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/i18n/server", async () => {
  const { zhCN } = await import("@/i18n/zh-CN");
  return { getDict: async () => ({ dict: zhCN, locale: "zh-CN" }) };
});
vi.mock("@/components/ui/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
const row = {
  torrent_id: 7, torrent_name: "旧片修复版", status: "violated",
  required_seconds: 172800, seeded_seconds: 86400,
  deadline: "2020-12-15T00:00:00Z",
};
const page = {
  counts: { open: 20, satisfied: 35, violated: 1, pardoned: 4 },
  page: 1, total: 1, per: 20, rows: [row],
  default_seed_hours: 48, default_days: 14,
};
const params = { searchParams: Promise.resolve({ status: "violated" }) };

afterEach(() => { vi.restoreAllMocks(); });

describe.each([true, false])("H&R（窄屏=%s）", (compact) => {
  it("确认前显示报价和目标，拦截连点并按确认价格提交", async () => {
    vi.spyOn(media, "useIsCompact").mockReturnValue(compact);
    vi.spyOn(api, "get").mockResolvedValue({ ...page, pardon_price: 3500 });
    const post = vi.spyOn(api, "post").mockResolvedValue({});
    render(await MyHrPage(params));
    expect(screen.getByText("总记录 60")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: /3,500/ });
    fireEvent.click(button);
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent(row.torrent_name);
    expect(dialog).not.toHaveTextContent(zhCN.ui.confirmDelete);
    expect(post).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole("button", { name: /3,500/ });
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/api/v1/me/hr/pardon", {
      torrent_id: 7, expected_price: 3500,
    });
  });

  it("缺失报价时仍可申诉，不显示默认价格的扣费入口", async () => {
    vi.spyOn(media, "useIsCompact").mockReturnValue(compact);
    vi.spyOn(api, "get").mockResolvedValue(page);
    render(await MyHrPage(params));
    expect(screen.getByText(row.torrent_name)).toBeInTheDocument();
    expect(screen.getByText(zhCN.myhr.appeal)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /免罪/ })).toBeNull();
  });

  it("已达标不显示虚假逾期，越界后回到最后一页", async () => {
    vi.spyOn(media, "useIsCompact").mockReturnValue(compact);
    const get = vi.spyOn(api, "get")
      .mockResolvedValueOnce({ ...page, rows: [], total: 35 })
      .mockResolvedValue({
        ...page, rows: [{ ...row, status: "satisfied" }], total: 35,
      });
    render(await MyHrPage({
      searchParams: Promise.resolve({ page: "3", status: "satisfied" }),
    }));
    expect(get).toHaveBeenLastCalledWith(
      "/api/v1/me/hr?page=2&per=20&status=satisfied",
    );
    expect(screen.getByText(row.torrent_name)).toBeInTheDocument();
    expect(screen.queryByText(/已逾期/)).toBeNull();
  });
});
