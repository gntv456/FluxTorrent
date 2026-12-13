import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { zhCN } from "@/i18n/zh-CN";
import {
  ContractSignBoard,
  type TiersResp,
  type OpenContract,
} from "@/app/(main)/contracts/_parts/sign-board";

/** 契约签约台：已签的档位不在当前价目里（站长停用或改过那一档）。
 *
 *  2026-12-13 复查发现：逐卡比对找不到已签档位 ⇒ 价目卡全判成「锁定」、
 *  一个开关都没有——用户当月明明签了约，却关不掉自动续约（比改动前更糟）。
 *  现在这些契约单独补一张带开关的卡。与 contract-sign-board.test.tsx
 *  分家是守 300 行门禁。 */

const GB = 1024 ** 3;
const TB = 1024 * GB;
const T500 = 500 * GB;

const { post, refresh } = vi.hoisted(() => ({
  post: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/api-client")>();
  return { ...actual, api: { post } };
});

const tier = (kind: string, label: string, target: number, sort: number) => ({
  kind,
  label,
  target,
  reward: sort * 1000,
  penalty: sort * 500,
  sort,
});

const signed1T: OpenContract = {
  kind: "seed",
  target: TB,
  auto_renew: true,
};

function mount(tiers: TiersResp["tiers"], open: OpenContract[]) {
  return render(
    <ContractSignBoard
      tiers={{ enabled: true, eligible: true, progress: null, tiers }}
      open={open}
      dict={zhCN}
    />,
  );
}
const count = (name: string) =>
  screen.queryAllByRole("button", { name }).length;
const btn = (name: string) => screen.getByRole("button", { name });
const withTier = (tpl: string, tierLabel: string) =>
  tpl.replace("{tier}", tierLabel);

beforeEach(() => {
  post.mockReset();
  refresh.mockReset();
  post.mockResolvedValue({});
});

describe("契约签约台：已签档位不在价目里", () => {
  it("已签的那一档被停用：补一张带开关的卡，仍能关自动续约", () => {
    mount([tier("seed", "500GB", T500, 1), tier("seed", "2TB", 2 * TB, 3)], [
      signed1T,
    ]);
    expect(screen.getByText(zhCN.contracts.signedTierTitle)).toBeTruthy();
    expect(count(zhCN.contracts.renewOn)).toBe(1);
    expect(count(zhCN.contracts.renewOff)).toBe(1);
    // 补卡写明已签的是 1TB
    expect(
      screen.getByText(withTier(zhCN.contracts.lockedNote, "1 TB")),
    ).toBeTruthy();
    // 价目里的两档仍是「换档要等下月」，且没有签约按钮
    expect(
      screen.getAllByText(withTier(zhCN.contracts.lockedOther, "1 TB")).length,
    ).toBe(2);
    expect(count(zhCN.contracts.sign)).toBe(0);
  });

  it("已签那一档的目标值被改过：同样补卡，三张价目卡都锁定", () => {
    mount(
      [
        tier("seed", "500GB", T500, 1),
        tier("seed", "1TB", 1.5 * TB, 2),
        tier("seed", "2TB", 2 * TB, 3),
      ],
      [signed1T],
    );
    expect(count(zhCN.contracts.renewOn)).toBe(1);
    expect(
      screen.getAllByText(withTier(zhCN.contracts.lockedOther, "1 TB")).length,
    ).toBe(3);
    expect(count(zhCN.contracts.sign)).toBe(0);
  });

  it("点补卡上的开关：请求带的还是当初签的那一档", async () => {
    mount([tier("seed", "500GB", T500, 1), tier("seed", "2TB", 2 * TB, 3)], [
      signed1T,
    ]);
    fireEvent.click(btn(zhCN.contracts.renewOff));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith("/api/v1/contracts/sign", {
      kind: "seed",
      target: TB,
      auto_renew: false,
    });
    expect(screen.getByText(zhCN.contracts.renewChanged)).toBeTruthy();
  });

  it("档位表完整时不显示补卡区域", () => {
    const full = [
      tier("seed", "500GB", T500, 1),
      tier("seed", "1TB", TB, 2),
      tier("seed", "2TB", 2 * TB, 3),
    ];
    mount(full, [signed1T]);
    expect(screen.queryByText(zhCN.contracts.signedTierTitle)).toBeNull();
    // 开关在已签的 1TB 价目卡上
    expect(count(zhCN.contracts.renewOn)).toBe(1);
  });
});
