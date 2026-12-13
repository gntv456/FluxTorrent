import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ApiError } from "@/lib/api-client";
import { deepMergeDict } from "@/i18n/merge";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";
import { en } from "@/i18n/en";
import { ja } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";
import {
  ContractSignBoard,
  type TiersResp,
  type OpenContract,
} from "@/app/(main)/contracts/_parts/sign-board";

/** 契约签约台（2026-12-13）：当月已签的类型不再摆「签约」。
 *
 *  后端对已签的月只翻自动续约、不换档（gaps_http/contract.rs），可页面
 *  两个按钮照常可点、还都报「签约成功」——点 2TB 想升档的人以为签上了，
 *  实际只是把 1TB 的自动续约关了。现在：已签那张卡 = 自动续约开关，
 *  同类型其他档位置灰且没有按钮，未签的类型照旧。 */

const GB = 1024 ** 3;
const TB = 1024 * GB;

const { post, refresh } = vi.hoisted(() => ({
  post: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/api-client")>();
  return { ...actual, api: { post } };
});

// setup 把 useI18n 钉成 zh-CN；本文件四语各渲一遍，就地覆盖。
const h = vi.hoisted(() => ({ dict: null as unknown }));
vi.mock("@/i18n/client", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/i18n/client")>();
  return { ...orig, useI18n: () => ({ dict: h.dict ?? zhCN }) };
});

const DICTS: [string, Dict][] = [
  ["zh-CN", zhCN],
  ["zh-TW", deepMergeDict(zhCN, zhTW)],
  ["en", deepMergeDict(zhCN, en)],
  ["ja", deepMergeDict(zhCN, ja)],
];

const tier = (
  kind: string,
  label: string,
  target: number,
  sort: number,
) => ({
  kind,
  label,
  target,
  reward: sort * 1000,
  penalty: sort * 500,
  sort,
});

// 与线上价目同值（0427 迁移种子）：500GB 档实际是 500×2^30 字节
const T500 = 500 * GB;
const tiers: TiersResp = {
  enabled: true,
  eligible: true,
  progress: null,
  tiers: [
    tier("seed", "500GB", T500, 1),
    tier("seed", "1TB", TB, 2),
    tier("seed", "2TB", 2 * TB, 3),
    tier("publish", "5种", 5, 1),
    tier("publish", "10种", 10, 2),
  ],
};

const signed1T: OpenContract = {
  kind: "seed",
  target: TB,
  auto_renew: true,
};

function mount(open: OpenContract[]) {
  return render(
    <ContractSignBoard tiers={tiers} open={open} dict={h.dict as Dict} />,
  );
}
const count = (name: string) =>
  screen.queryAllByRole("button", { name }).length;
const btn = (name: string) => screen.getByRole("button", { name });
const withTier = (tpl: string, tierLabel: string) =>
  tpl.replace("{tier}", tierLabel);

beforeEach(() => {
  h.dict = zhCN;
  post.mockReset();
  refresh.mockReset();
  post.mockResolvedValue({});
});

describe("契约签约台：未签的类型照旧", () => {
  it("每档两个按钮都在", () => {
    mount([]);
    expect(count(zhCN.contracts.sign)).toBe(5);
    expect(count(zhCN.contracts.signAuto)).toBe(5);
  });

  it("点「签约并自动续约」带 auto_renew=true，提示签约成功", async () => {
    mount([]);
    const autoBtns = screen.getAllByRole("button", {
      name: zhCN.contracts.signAuto,
    });
    fireEvent.click(autoBtns[2]);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/api/v1/contracts/sign", {
      kind: "seed",
      target: 2 * TB,
      auto_renew: true,
    });
    expect(screen.getByText(zhCN.contracts.signedOk)).toBeTruthy();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("没有任何置灰说明和自动续约开关", () => {
    mount([]);
    expect(count(zhCN.contracts.renewOn)).toBe(0);
    expect(count(zhCN.contracts.renewOff)).toBe(0);
    expect(screen.queryByText(/当月已签/)).toBeNull();
  });
});

describe("契约签约台：当月已签 1TB", () => {
  it("已签卡只有开关两钮，没有「签约」", () => {
    mount([signed1T]);
    expect(count(zhCN.contracts.sign)).toBe(2);
    expect(count(zhCN.contracts.signAuto)).toBe(2);
    expect(count(zhCN.contracts.renewOn)).toBe(1);
    expect(count(zhCN.contracts.renewOff)).toBe(1);
  });

  it("同类型其他档位没有按钮，并写明已签的是 1TB、换档要等下月", () => {
    mount([signed1T]);
    // 两张锁定卡的说明里，{tier} 都是**已签的**那一档——写成当前卡的档位
    // 就成了「当月已签 500GB」，与事实相反
    expect(
      screen.getAllByText(withTier(zhCN.contracts.lockedOther, "1 TB")).length,
    ).toBe(2);
    for (const wrong of ["500 GB", "2 TB"]) {
      expect(
        screen.queryByText(withTier(zhCN.contracts.lockedOther, wrong)),
      ).toBeNull();
    }
    // 锁定卡里没有任何按钮（签约按钮只剩发布类的两个）
    expect(count(zhCN.contracts.sign)).toBe(2);
    expect(count(zhCN.contracts.signAuto)).toBe(2);
  });

  it("已签卡写明档位锁定", () => {
    mount([signed1T]);
    expect(
      screen.getByText(withTier(zhCN.contracts.lockedNote, "1 TB")),
    ).toBeTruthy();
  });

  it("自动续约开着：只有「开启」钮是按下态", () => {
    mount([signed1T]);
    expect(btn(zhCN.contracts.renewOn).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(btn(zhCN.contracts.renewOff).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("自动续约关着：只有「关闭」钮是按下态", () => {
    mount([{ ...signed1T, auto_renew: false }]);
    expect(btn(zhCN.contracts.renewOn).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(btn(zhCN.contracts.renewOff).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("点「关闭自动续约」带 auto_renew=false，提示档位不变", async () => {
    mount([signed1T]);
    fireEvent.click(btn(zhCN.contracts.renewOff));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/api/v1/contracts/sign", {
      kind: "seed",
      target: TB,
      auto_renew: false,
    });
    expect(screen.getByText(zhCN.contracts.renewChanged)).toBeTruthy();
    expect(screen.queryByText(zhCN.contracts.signedOk)).toBeNull();
  });

  it("后端报错显示后端消息", async () => {
    post.mockRejectedValueOnce(new ApiError(1002, "来自后端"));
    mount([signed1T]);
    fireEvent.click(btn(zhCN.contracts.renewOn));
    expect(await screen.findByRole("alert")).toHaveTextContent("来自后端");
  });
});

describe("契约签约台：同时签了发布契约", () => {
  it("发布类照常显示两个签约按钮", () => {
    mount([signed1T, { kind: "publish", target: 5, auto_renew: false }]);
    expect(count(zhCN.contracts.sign)).toBe(0);
    expect(count(zhCN.contracts.renewOn)).toBe(2);
  });
});

describe("契约签约台：四语", () => {
  for (const [locale, dict] of DICTS) {
    it(`${locale}：已签卡的说明与开关文案走字典`, () => {
      h.dict = dict;
      const t = dict.contracts;
      mount([signed1T]);
      expect(count(t.renewOn)).toBe(1);
      expect(count(t.renewOff)).toBe(1);
      expect(screen.getByText(withTier(t.lockedNote, "1 TB"))).toBeTruthy();
      expect(screen.getAllByText(withTier(t.lockedOther, "1 TB")).length).toBe(
        2,
      );
    });
  }
});
