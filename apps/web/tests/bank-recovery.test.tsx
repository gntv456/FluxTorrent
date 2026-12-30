import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BankCard } from "@/components/bank-actions";
import { zhCN as dict } from "@/i18n/zh-CN";
import { api } from "@/lib/api-client";
import { toast } from "@/components/ui/toast";

vi.mock("@/lib/api-client", async (actual) => ({
  ...await actual<typeof import("@/lib/api-client")>(),
  api: { get: vi.fn(), post: vi.fn() },
}));
vi.mock("@/components/ui/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
const ov = {
  spark_balance: 9000, demand: { balance: 420, annual_rate_bp: 100 },
  loan: null, net_asset: 9600, loan_outstanding: 0, max_loan: 5000,
  fixed: { active_total: 180, active_count: 1 },
  limits: {
    min_deposit: 100, max_deposit: 1000, min_demand: 50, min_loan: 100,
    penalty_bp: 10,
  },
  fixed_rates: [{ term_days: 365, annual_rate: 0.03 }],
  loan_rates: [], site: {
    settle_healthy: true, demand_total: 420, demand_count: 1,
    fixed_active_total: 180, fixed_count: 1, loan_count: 0,
    loan_outstanding_total: 0, today_interest_records: 0,
  },
};
const deposits = [{
  id: 41, amount: 180, term_days: 7, rate: 0.01, interest: 3,
  paid_interest: 0, status: 0, start_at: "2024-02-01T01:00:00Z",
  maturity_at: "2024-02-08T01:00:00Z",
}];
const post = vi.mocked(api.post);
const get = vi.mocked(api.get);
const button = (name: string) => screen.getByRole("button", { name });
const answer = async (path: string) => {
  if (path.endsWith("/overview")) return ov;
  if (path.endsWith("/deposits")) return deposits;
  return [];
};

beforeEach(() => {
  vi.resetAllMocks();
  get.mockImplementation(answer);
});

describe("银行资产操作", () => {
  it("存单有记录也不能掩盖总览失败，重试恢复后展示实付额", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    post.mockResolvedValueOnce({ paid: 183, matured: true, penalty: 0 });
    render(<BankCard />);
    expect(await screen.findByRole("alert"))
      .toHaveTextContent(dict.common.loadFailed);
    fireEvent.click(button(dict.common.retry));
    const withdraw = await screen.findByRole("button", {
      name: dict.bank.bankDepositNow,
    });
    fireEvent.click(withdraw);
    await waitFor(() => expect(toast.success)
      .toHaveBeenCalledWith(expect.stringContaining("183")));
    expect(post).toHaveBeenCalledExactlyOnceWith(
      "/api/v1/bank/withdraw", { deposit_id: 41 },
    );
  });

  it("存款金额校验；断网重试复用请求键，成功后同金额启用新键", async () => {
    post.mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({});
    render(<BankCard />);
    const input = await screen.findByRole("spinbutton");
    const save = button(dict.bank.bankConfirmDeposit);
    const fill = (v: string) => fireEvent.change(input, {
      target: { value: v },
    });
    for (const v of ["-2", "99", "100.5", "1001"]) {
      fill(v);
      expect(save).toBeDisabled();
    }
    fill("200");
    fireEvent.click(save);
    await waitFor(() => expect(save).toBeEnabled());
    expect(input).toHaveValue(200);
    fireEvent.click(save);
    await waitFor(() => expect(input).toHaveValue(null));
    fill("200");
    fireEvent.click(save);
    await waitFor(() => expect(input).toHaveValue(null));
    const keys = post.mock.calls.map(([, body]) =>
      (body as { idempotency_key: string }).idempotency_key);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("利息读取错误不是空记录，重试只读数据", async () => {
    get.mockImplementation(async path => {
      if (path.endsWith("/interest/records")) throw new Error("offline");
      return answer(path);
    });
    render(<BankCard />);
    fireEvent.click(await screen.findByRole("tab", {
      name: dict.bank.bankTabRecords,
    }));
    expect(screen.getByRole("alert")).toHaveTextContent(dict.common.loadFailed);
    get.mockImplementation(answer);
    fireEvent.click(button(dict.common.retry));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(post).not.toHaveBeenCalled();
  });
});
