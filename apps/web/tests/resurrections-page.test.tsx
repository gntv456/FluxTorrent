import {
  fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";

const { apiGet, apiPost, refresh } = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("@/lib/api-client", async (load) => ({
  ...await load<typeof import("@/lib/api-client")>(),
  api: { get: apiGet, post: apiPost },
}));
vi.mock("@/components/module-gate", () => ({
  requireModule: () => Promise.resolve(null),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh }),
}));
vi.mock("@/i18n/server", () => ({
  getDict: () => Promise.resolve({ dict: zhCN }),
}));
vi.mock("@/lib/site-profile", async (load) => ({
  ...await load<typeof import("@/lib/site-profile")>(),
  getSiteProfile: () => Promise.resolve({ modules: {} }),
}));
vi.mock("../app/(main)/torrents/_parts/tcs", () => ({
  TorrentsColSettings: () => null,
}));
vi.mock("@/components/torrent-table", () => ({
  TorrentTr: ({ extra }: { extra: React.ReactNode }) => <tr>{extra}</tr>,
}));

import ResurrectionsPage from "../app/(main)/resurrections/page";

async function show(params: Record<string, string>) {
  const searchParams = Promise.resolve(params);
  const page = await ResurrectionsPage({ searchParams });
  render(<LocaleProvider dict={zhCN} locale="zh-CN">{page}</LocaleProvider>);
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  refresh.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

describe("resurrection navigation", () => {
  it("requests the actual API page while keeping the search term", async () => {
    apiGet.mockResolvedValue({ items: [], total: 40, page: 2, per_page: 20 });
    await show({ p: "2", limit: "20", view: "poster", keyword: "rescue" });
    await screen.findByText(zhCN.resurrect.empty);
    expect(apiGet.mock.calls).toEqual([
      ["/api/v1/resurrections?limit=20&page=2&keyword=rescue"],
    ]);
  });

  it("loads personal tasks independently of the public list", async () => {
    apiGet.mockImplementation((url: string) => url.endsWith("/mine")
      ? Promise.resolve([[207, 900, 48, "2026-01-01", "open", 4100]])
      : Promise.reject(new Error("public list unavailable")));
    await show({ tab: "mine" });
    expect(await screen.findByRole("link", { name: "#207" })).toBeTruthy();
    expect(apiGet.mock.calls).toEqual([["/api/v1/resurrections/mine"]]);
  });

  it.each(["card", "poster", "table"] as const)(
    "can confirm a rescue in %s view, including compact table rows",
    async (view) => {
      if (view === "table") {
        vi.stubGlobal("matchMedia", () => ({
          matches: true,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }));
      }
      apiGet.mockResolvedValue({
        items: [{
          id: 81, category_id: 1, name: "Rescue probe", tags: [],
          size: 100, seeders: 0, leechers: 0, times_completed: 0,
          created_at: "2026-01-01", approval_status: 1, comments: 0,
          required_hours: 48, reward_sparks: 1234, can_claim: true,
        }],
        total: 1,
        page: 1,
        per_page: 50,
      });
      apiPost.mockResolvedValue({ required_hours: 48, reward_sparks: 1234 });
      await show({ view });
      const label = zhCN.resurrect.claimBtn;
      const buttons = screen.getAllByRole("button", { name: label });
      const action = view === "table"
        ? buttons.find((b) => b.closest(".trow-swipe"))
        : buttons[0];
      expect(action?.closest("a")).toBeNull();
      fireEvent.click(action!);
      const dialog = await screen.findByRole("alertdialog", { name: label });
      expect(dialog.textContent).toContain("48");
      expect(dialog.textContent).toContain("1234");
      fireEvent.click(within(dialog).getByRole("button", { name: label }));
      await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      expect(apiPost).toHaveBeenCalledWith("/api/v1/resurrections/claim", {
        torrent_id: 81,
      });
    },
  );
});
