import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AdminApplications } from "@/components/admin-applications";
import { ApiError } from "@/lib/api-client";
import { deepMergeDict } from "@/i18n/merge";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";
import { en } from "@/i18n/en";
import { ja } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";

/** 入站申请审核面板四语（2026-12-13）。
 *
 *  面板此前整块硬编码简体：非简体界面下工具标题是译好的，点进去却是中文。
 *  本地库没有申请数据，浏览器只能看到空态，所以带状态的三行用组件渲染验。 */

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return { ...actual, api: { get, post } };
});

// setup（vitest.setup.ts）把 useI18n 全局钉成 zh-CN；本文件要四语各渲一遍，
// 就地覆盖成「读当前语言的字典」。只影响本文件，不动全局装配。
const h = vi.hoisted(() => ({ dict: null as unknown }));

vi.mock("@/i18n/client", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/i18n/client")>();
  const { zhCN } = await import("@/i18n/zh-CN");
  return {
    ...orig,
    useI18n: () => ({
      dict: (h.dict as Dict | null) ?? zhCN,
      locale: "zh-CN",
      currency: "魔力",
    }),
  };
});

const rows = [
  {
    id: 7,
    username: "alpha",
    email: "a@example.com",
    proof_links: "https://x/1\nhttps://x/2",
    reason: "r7",
    status: 0,
  },
  {
    id: 6,
    username: "bravo",
    email: "b@example.com",
    proof_links: "https://x/3",
    reason: "r6",
    status: 1,
  },
  {
    id: 5,
    username: "charlie",
    email: "c@example.com",
    proof_links: "",
    reason: "r5",
    status: 2,
  },
];

const DICTS: [string, Dict][] = [
  ["zh-CN", zhCN],
  ["zh-TW", zhTW],
  ["en", en],
  ["ja", deepMergeDict(zhCN, ja)],
];

function mount() {
  return render(<AdminApplications />);
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  get.mockResolvedValue({ items: rows });
});

describe("AdminApplications 四语", () => {
  for (const [locale, dict] of DICTS) {
    const t = dict.adminApplications;

    it(`${locale}：三种状态、按钮、占位符都走字典`, async () => {
      h.dict = dict;
      mount();
      await screen.findByText("alpha");
      expect(screen.getByText(t.statusPending)).toBeTruthy();
      expect(screen.getAllByText(t.statusApproved).length).toBe(1);
      expect(screen.getAllByText(t.statusRejected).length).toBe(1);
      expect(screen.getByPlaceholderText(t.notePh)).toBeTruthy();
      expect(screen.getByRole("button", { name: t.approve })).toBeTruthy();
      expect(screen.getByRole("button", { name: t.reject })).toBeTruthy();
      // 面板内不再重复标题：工具名由外壳的 PageHeader 渲染
      expect(screen.queryByRole("heading")).toBeNull();
    });

    it(`${locale}：没有申请时显示空态`, async () => {
      h.dict = dict;
      get.mockResolvedValue({ items: [] });
      mount();
      expect(await screen.findByText(t.empty)).toBeTruthy();
    });

    it(`${locale}：通过后提示里带上邀请码`, async () => {
      h.dict = dict;
      post.mockResolvedValue({ invite_code: "FLX-ABCD" });
      mount();
      await screen.findByText("alpha");
      fireEvent.click(screen.getByRole("button", { name: t.approve }));
      await waitFor(() => {
        expect(
          screen.getByText(t.approvedMsg.replace("{code}", "FLX-ABCD")),
        ).toBeTruthy();
      });
      expect(post).toHaveBeenCalledWith(
        "/api/v1/admin/applications/decide",
        { id: 7, action: "approve", note: "" },
      );
    });

    it(`${locale}：后端报错显示后端消息，其它异常显示字典文案`, async () => {
      h.dict = dict;
      post.mockRejectedValueOnce(new ApiError(1002, "来自后端"));
      mount();
      await screen.findByText("alpha");
      fireEvent.click(screen.getByRole("button", { name: t.reject }));
      expect(await screen.findByText("来自后端")).toBeTruthy();
      post.mockRejectedValueOnce(new Error("boom"));
      fireEvent.click(screen.getByRole("button", { name: t.reject }));
      expect(await screen.findByText(t.opFail)).toBeTruthy();
    });
  }

  it("取数失败显示错误面板", async () => {
    h.dict = zhCN;
    get.mockRejectedValueOnce(new Error("down"));
    mount();
    // ErrorPanel 是共用原语，这里只确认没被吞成「暂无申请」
    await waitFor(() => {
      expect(screen.queryByText(zhCN.adminApplications.empty)).toBeNull();
    });
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
