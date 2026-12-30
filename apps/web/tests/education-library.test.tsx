import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { api, paged } from "@/lib/api-client";
import { buildNav } from "@/lib/nav-menu";
import EducationPage from "../app/(main)/education/page";
import { TorrentsSearchBox }
  from "../app/(main)/torrents/_parts/torrents-search-box";
import { TorrentWorks } from "../app/(main)/torrents/_parts/torrents-works";
import { withParam } from "../app/(main)/torrents/_parts/torrents-utils";

vi.mock("next/navigation", async (load) => ({
  ...await load<typeof import("next/navigation")>(),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
}));

const categories = [
  { id: 42, key: "general_edu", name: "教育资源" },
  { id: 102, parent_id: 42, name: "小学" },
  { id: 1, key: "general_movie", name: "电影" },
];
const grades = [{ id: 3, name: "三年级" }, { id: 7, name: "初一" }];
const subjects = [{ id: 201, name: "数学" }];

vi.mock("@/lib/site-profile", async (load) => ({
  ...await load<typeof import("@/lib/site-profile")>(),
  getSiteProfile: async () => ({
    site_type: "general",
    categories,
    torrent_dicts: { grades: [], education_grades: grades },
    modules: {},
  }),
  getEducationSubjects: async () => subjects,
}));
vi.mock("@/lib/api-client", async (load) => ({
  ...await load<typeof import("@/lib/api-client")>(),
  paged: vi.fn(),
  api: { get: vi.fn() },
}));
vi.mock("@/i18n/server", () => ({
  getDict: async () => ({ dict: zhCN }),
}));
vi.mock("../app/(main)/torrents/_parts/search-suggest", () => ({
  SearchSuggest: () => null,
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("education navigation and listing", () => {
  it("builds stage, grade and subject links from site options", () => {
    const r = buildNav({
      nav: zhCN.nav, tabbar: zhCN.tabbar, currency: "魔力",
      modules: () => true, customItems: [], siteType: "education",
      educationCats: [
        { id: 33, key: "edu_primary", name: "小学" },
        { id: 34, key: "game_pc", name: "PC 游戏" },
      ],
      educationGrades: grades,
      educationSubjects: subjects,
    });
    const edu = r.primary.find((p) => p.edu);
    expect(edu?.href).toBe("/education");
    expect(edu?.sub?.map((s) => s.href)).toEqual(["/education?stage=33"]);
    expect(edu?.sub?.[0].items[1].children?.map((s) => s.href)).toEqual([
      "/education?stage=33&grade_id=3&sec_subject=201",
    ]);
    expect(edu?.sub?.[0].items).toHaveLength(2);
  });

  it("migrates the old shortcut and keeps filtered links", () => {
    const old = (id: number, params: string) => ({
      id, parent_id: 0, label: "学习", url: `/torrents?${params}`,
      location: "topbar",
    });
    const r = buildNav({
      nav: zhCN.nav, tabbar: zhCN.tabbar, currency: "魔力",
      modules: () => true, educationCats: categories,
      customItems: [
        old(1, "category_id=42"), old(2, "category_id=42&official=1"),
      ] as never,
    });
    expect(r.primary.map((p) => p.href)).toEqual([
      "/education", "/torrents?category_id=42&official=1",
    ]);
  });

  it("scopes school filters and pagination to education", async () => {
    vi.mocked(paged).mockResolvedValue({
      total_estimate: 48, items: [], next_cursor: null,
    });
    const searchParams = Promise.resolve({
      stage: "102", grade_id: "3", sec_subject: "201", search: " 教材 ", p: "2",
    });
    render(await EducationPage({ searchParams }));
    expect(screen.getByRole("heading", { name: "教育资源" })).toBeTruthy();
    expect(paged).toHaveBeenCalledWith("/api/v1/torrents", {
      category_id: "102", grade_id: 3, sec_subject: 201,
      search: "教材", page: "2", limit: 20, alive: 0,
    });
    const next = screen.getByRole("link", { name: zhCN.common.nextPage });
    const href = new URL(next.getAttribute("href")!, "http://localhost");
    expect(href.pathname).toBe("/education");
    expect(href.searchParams.get("stage")).toBe("102");
    expect(href.searchParams.get("p")).toBe("3");
  });

  it("never applies a non-education category from the URL", async () => {
    vi.mocked(paged).mockResolvedValue({
      items: [], total_estimate: 0, next_cursor: null,
    });
    await EducationPage({ searchParams: Promise.resolve({ stage: "1" }) });
    expect(paged).toHaveBeenCalledWith("/api/v1/torrents",
      expect.objectContaining({ category_id: "42" }));
  });
});

describe("library searches", () => {
  it("submits the existing filters from the folded search", () => {
    const { container } = render(
      <TorrentsSearchBox
        dict={zhCN}
        sp={{ category_id: "7", official: "0", sec_subject: "201", p: "2" }}
        categories={[]} tags={[]} secDict={null} dimKinds={[]}
        selectedCats={new Set()} chips={[]} advancedOpen={false}
        advLazy nonSearchChips={0} showImdb={false} withParam={withParam}
      />,
    );
    const data = new FormData(container.querySelector("form")!);
    expect(data.get("category_id")).toBe("7");
    expect(data.get("official")).toBe("0");
    expect(data.get("sec_subject")).toBe("201");
    expect(data.has("p")).toBe(false);
  });

  it("shows a clear link when filtered works have no results", async () => {
    vi.mocked(api.get).mockResolvedValue({ items: [], total: 0 });
    render(await TorrentWorks({
      dict: zhCN, locale: "zh-CN", cats: [], view: "poster", perPage: 20,
      workFields: [], withParam,
      sp: { group: "1", view: "poster", official: "0", p: "2" },
    }));
    const clear = screen.getByRole("link", { name: /清/ });
    expect(clear.getAttribute("href")).toBe("/torrents?group=1&view=poster");
  });
});
