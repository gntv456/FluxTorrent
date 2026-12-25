import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { LocaleProvider } from "@/i18n/client";
import type { PreserveEnvelope } from "@fluxtorrent/domain-types";

const mocks = vi.hoisted(() => ({
  getPreserve: vi.fn(),
  redirect: vi.fn(),
  gate: vi.fn(),
}));
vi.mock("@/lib/data", () => ({ getPreserve: mocks.getPreserve }));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/i18n/server", () => ({ getDict: async () => ({ dict: zhCN }) }));
vi.mock("@/lib/site-profile", async (load) => ({
  ...(await load<typeof import("@/lib/site-profile")>()),
  getSiteProfile: async () => ({ modules: {}, categories: [] }),
  getTorrentDicts: async () => ({
    categories: [{ id: 4, name: "影视", parent_id: null }],
    media: [],
    sources: [],
    codecs: [],
    resolutions: [],
  }),
}));
vi.mock("@/components/module-gate", () => ({ requireModule: mocks.gate }));
vi.mock("@/components/seed-stats-card", () => ({ SeedStatsCard: () => null }));
vi.mock("../app/(main)/torrents/_parts/tcs", () => ({
  TorrentsColSettings: () => null,
}));
vi.mock("@/components/torrent-row-card", () => ({
  TorrentRowList: () => <div data-testid="rows" />,
}));
vi.mock("@/components/torrent-table", () => ({
  TorrentTr: () => (
    <tr>
      <td>示例种子</td>
    </tr>
  ),
}));

import PreservePage from "../app/(main)/preserve/page";
const dict = zhCN;

const stats = {
  preserving: 1248,
  continued: 27,
  official: 941,
  general: 307,
  today_in: 65,
  today_out: 8,
};
const data: PreserveEnvelope = {
  stats,
  total: 121,
  page: 2,
  per_page: 50,
  bonus_per_day: 10,
  items: [
    {
      id: 1,
      torrent_id: 1,
      name: "示例种子",
      info_hash: "abc",
      size: 1,
      seeders: 2,
      claimed_by: null,
      small_descr: null,
      category_id: 4,
      medium_id: null,
      grade_id: null,
      edition_id: null,
      leechers: 0,
      times_completed: 0,
      comments: 0,
      official: false,
      anonymous: false,
      sticky: false,
      promotion: null,
      promotion_ends_at: null,
      rating: null,
      poster: null,
      imdb_id: null,
      approval_status: 1,
      owner_name: null,
      created_at: "2026-01-01",
    },
  ],
};

beforeEach(() => {
  mocks.getPreserve.mockReset().mockResolvedValue(data);
  mocks.redirect.mockReset();
  mocks.gate.mockReset().mockResolvedValue(null);
});

describe("保种区页面", () => {
  it("展示状态、保留查询参数并接入三视图与 RSS", async () => {
    const params = { p: "2", limit: "50", keyword: "film", sort: "seeders" };
    const page = await PreservePage({ searchParams: Promise.resolve(params) });
    const { container } = render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        {page}
      </LocaleProvider>,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "保种区" }),
    ).toBeTruthy();
    expect(container.querySelector(".preserve-banner__primary")?.textContent)
      .toContain("1,248颗");
    expect(
      screen.getByRole("combobox", { name: zhCN.torrents.viewLabel }),
    ).toBeTruthy();
    const controls = container.querySelector(".preserve-tools");
    expect(controls?.hasAttribute("open")).toBe(true);
    expect(
      screen.getByRole<HTMLInputElement>("searchbox", {
        name: zhCN.preserve.keyword,
      }).value,
    ).toBe("film");
    expect(
      screen
        .getByRole("link", { name: dict.getrss.tokenTitle })
        .getAttribute("href"),
    ).toBe("/getrss?preserve=1");
    expect(mocks.getPreserve).toHaveBeenCalledWith({
      keyword: "film",
      sort: "seeders",
      page: "2",
      limit: "50",
    });
    expect(mocks.redirect).not.toHaveBeenCalled();
    // 种源接力链接仍有出口：可访问名来自可见文案（语音控制可按可见词命中），
    // 完整说明留在 title，不再用 aria-label 覆盖它。
    const rescueLink = screen.getByRole("link", {
      name: new RegExp(zhCN.preserve.rescueTag),
    });
    expect(rescueLink.getAttribute("href")).toBe("/resurrections");
    expect(rescueLink.textContent).toContain(zhCN.preserve.rescueTag);
    expect(rescueLink.textContent).toContain(zhCN.resurrect.title);
    expect(rescueLink).not.toHaveAttribute("aria-label");
    expect(rescueLink.getAttribute("title")).toBe(
      zhCN.preserve.resurrectionHint,
    );
    // 订阅入口收在列表工具区顶部：不另起大卡，也不被长列表沉到页脚。
    const rss = container.querySelector(".preserve-rss");
    const list = container.querySelector("#preserve-resources");
    expect(list?.contains(rss)).toBe(true);
    const filter = container.querySelector("#preserve-filter");
    expect(rss?.compareDocumentPosition(filter!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  it("首屏不渲染旧英雄卡与流程，规则入口默认收起", async () => {
    const page = await PreservePage({ searchParams: Promise.resolve({}) });
    const { container } = render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        {page}
      </LocaleProvider>,
    );
    expect(container.querySelector(".preserve-pulse")).toBeNull();
    expect(container.querySelector(".preserve-flow")).toBeNull();
    const rules = container.querySelector(
      "details.preserve-rule",
    ) as HTMLDetailsElement | null;
    expect(rules?.open).toBe(false);
    expect(rules?.querySelector("summary")?.textContent).toBe(
      zhCN.preserve.ruleLabel,
    );
    expect(rules?.textContent).not.toContain("；。");
  });
  it("筛选无结果时保留用户输入并可重置", async () => {
    mocks.getPreserve.mockResolvedValueOnce({
      ...data,
      items: [],
      total: 0,
      stats: { ...stats, preserving: 0 },
      bonus_per_day: undefined,
    });
    const params = {
      keyword: "absent",
      scope: "general",
      status: "grace",
      category: "4",
    };
    const page = await PreservePage({ searchParams: Promise.resolve(params) });
    const { container } = render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        {page}
      </LocaleProvider>,
    );
    expect(screen.getByText(zhCN.preserve.empty)).toBeTruthy();
    expect(screen.getByText("4 项条件已生效")).toBeTruthy();
    expect(
      container.querySelector("details.preserve-tools")?.hasAttribute("open"),
    ).toBe(true);
    expect(
      screen
        .getAllByRole("link", { name: zhCN.preserve.reset })
        .some((a) => a.getAttribute("href") === "/preserve"),
    ).toBe(true);
  });
  it("筛选入口由 details summary 原生开合，不再重复放一枚首屏链接", async () => {
    const page = await PreservePage({ searchParams: Promise.resolve({}) });
    const { container } = render(
      <LocaleProvider dict={zhCN} locale="zh-CN">
        {page}
      </LocaleProvider>,
    );
    const panel = container.querySelector(
      "details.preserve-tools",
    ) as HTMLDetailsElement;
    expect(panel.open).toBe(false);
    const summary = panel.querySelector("summary");
    expect(summary?.textContent).toContain(zhCN.preserve.filterTitle);
    fireEvent.click(summary!);
    expect(panel.open).toBe(true);
  });
});
