"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import type {
  BankDeposit,
  BankInterestRecord,
  BankLoanHistoryItem,
  BankOverview,
} from "@/lib/data";
import {
  NetStrip,
  SiteBankPill,
  fmtNum,
  type BankTab,
} from "@/components/bank/net-strip";
import { DepositPanel } from "@/components/bank/deposit-panel";
import { DepositTable } from "@/components/bank/deposit-table";
import { LoanPanel } from "@/components/bank/loan-panel";
import { RecordsPanel } from "@/components/bank/records-panel";
import { Tabs, TabPanel } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { clientUuid } from "@/lib/client-uuid";
import { toast } from "@/components/ui/toast";

// 银行系统（2026-12-08 重设计）：净资产条 → 三页签（存款 / 贷款 / 记录）。
// 本文件只管状态与动作；展示拆在 components/bank/*。
// 重设计前是「站点横幅 + 6 格资产 + 2 面板 + 3 张无限长列表」全部平铺，
// 存单多的人（现网最多 100 笔）要滚十几屏才找到操作入口。

export function BankCard() {
  const { dict, currency } = useI18n();
  const [ov, setOv] = useState<BankOverview | null>(null);
  const [ovFailed, setOvFailed] = useState(false);
  const [deposits, setDeposits] = useState<BankDeposit[]>([]);
  const [loanHistory, setLoanHistory] = useState<BankLoanHistoryItem[]>([]);
  const [interest, setInterest] = useState<BankInterestRecord[]>([]);
  const [tab, setTab] = useState<BankTab>("save");
  const [amount, setAmount] = useState("");
  const [term, setTerm] = useState(365);
  const [demandAmount, setDemandAmount] = useState("");
  const [loanAmount, setLoanAmount] = useState("");
  const [loanTerm, setLoanTerm] = useState(30);
  const [repayAmount, setRepayAmount] = useState("");
  const [busy, setBusy] = useState(false);
  // 部分还款幂等键：一次输入会话一个键，成功后轮换（§8.2 幂等语义）
  const repayIdemRef = useRef<string>("");

  const refresh = useCallback(async () => {
    setOvFailed(false);
    try {
      setOv(await api.get<BankOverview>("/api/v1/bank/overview"));
    } catch {
      setOv(null);
      setOvFailed(true);
    }
    // 三张表失败只 setX([]) 会与「真没记录」分不开（P-314）：grab 吞错并弹 toast
    const grab = async <T,>(url: string, set: (v: T[]) => void) => {
      try {
        set(await api.get<T[]>(url));
      } catch {
        set([]);
        toast.error(dict.common.loadFailed);
      }
    };
    await Promise.all([
      grab<BankDeposit>("/api/v1/bank/deposits", setDeposits),
      grab<BankLoanHistoryItem>("/api/v1/bank/loans", setLoanHistory),
      grab<BankInterestRecord>("/api/v1/bank/interest/records", setInterest),
    ]);
  }, [dict]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  async function act(fn: () => Promise<string>) {
    setBusy(true);
    try {
      // A1 反馈协议：存取/贷款结果走 toast（失败带 requestId 芯片）
      toast.success(await fn());
      await refresh();
    } catch (e) {
      toast.error(
        e instanceof ApiError ? e.message : dict.common.networkError,
        { requestId: e instanceof ApiError ? e.requestId : undefined },
      );
    } finally {
      setBusy(false);
    }
  }

  const deposit = () =>
    act(async () => {
      await api.post("/api/v1/bank/deposit", {
        amount: Number(amount),
        term_days: term,
      });
      const n = Number(amount);
      setAmount("");
      return dict.review.bankDepositOk
        .replace("{n}", fmtNum(n))
        .replace("{magic}", currency);
    });
  const withdraw = (depositId: number) =>
    act(async () => {
      const r = await api.post<{ penalty: number; matured: boolean }>(
        "/api/v1/bank/withdraw",
        { deposit_id: depositId },
      );
      return r.matured
        ? dict.review.bankWithdrawOk
            .replace("{n}", "—")
            .replace("{magic}", currency)
        : dict.bank.penaltyTaken
            .replace("{n}", fmtNum(r.penalty))
            .replace("{magic}", currency);
    });
  const demandIn = () =>
    act(async () => {
      await api.post("/api/v1/bank/demand/deposit", {
        amount: Number(demandAmount),
      });
      const n = Number(demandAmount);
      setDemandAmount("");
      return dict.review.bankDepositOk
        .replace("{n}", fmtNum(n))
        .replace("{magic}", currency);
    });
  const demandOut = () =>
    act(async () => {
      await api.post("/api/v1/bank/demand/withdraw", {
        amount: Number(demandAmount),
      });
      const n = Number(demandAmount);
      setDemandAmount("");
      return dict.review.bankWithdrawOk
        .replace("{n}", fmtNum(n))
        .replace("{magic}", currency);
    });
  const loanApply = () =>
    act(async () => {
      await api.post("/api/v1/bank/loan/apply", {
        amount: Number(loanAmount),
        term_days: loanTerm,
      });
      setLoanAmount("");
      return dict.review.bankLoanOk;
    });
  const loanRepay = (partial?: number) =>
    act(async () => {
      if (partial !== undefined) {
        repayIdemRef.current ||= `web-repay-${clientUuid()}`;
        const r = await api.post<{
          paid: number;
          principal: number;
          interest: number;
          settled: boolean;
        }>("/api/v1/bank/loan/repay", {
          amount: partial,
          idempotency_key: repayIdemRef.current,
        });
        if (r.settled) {
          setRepayAmount("");
          repayIdemRef.current = "";
          return dict.bank.repaid
            .replace("{n}", fmtNum(r.paid))
            .replace("{magic}", currency);
        }
        // P0：部分还款成功必须轮换幂等键——键只在结清分支清，
        // 想分两次还清的玩家第二次必被后端判重锁死
        repayIdemRef.current = "";
        return dict.bank.repaidPartial
          .replace("{p}", fmtNum(r.principal))
          .replace("{i}", fmtNum(r.interest))
          .replace("{n}", fmtNum(r.paid))
          .replace("{magic}", currency);
      }
      const r = await api.post<{ paid: number }>("/api/v1/bank/loan/repay", {});
      return dict.bank.repaid
        .replace("{n}", fmtNum(r.paid))
        .replace("{magic}", currency);
    });

  // overview 拉取失败且无任何本地数据：显式错误态 + 重试
  if (ov === null) {
    if (ovFailed && deposits.length === 0 && loanHistory.length === 0) {
      return (
        <div role="alert" className="bank-error">
          <p>{dict.common.loadFailed}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => refresh()}
            className="bank-error__btn"
          >
            {dict.common.retry}
          </button>
        </div>
      );
    }
    // 加载中：不借用「暂无存单」文案——那会让首屏闪一下错误的空态
    return <p className="bank-note">{dict.common.loading}</p>;
  }

  const active = deposits.filter((d) => d.status === 0);
  const dueInterest = active.reduce((s, d) => s + d.interest, 0);
  const matured = active.filter(
    (d) => new Date(d.maturity_at).getTime() <= Date.now(),
  ).length;
  const overdue = ov.loan?.status === "defaulted";
  // 页签角标：默认页签之外有待办（到期未支取 / 贷款逾期）时不点进去也看得见
  const tag = (tone: "warn" | "danger", text: string) => (
    <Badge tone={tone} size="sm" className="num ml-1.5 align-middle">
      {text}
    </Badge>
  );
  const tabs = [
    {
      key: "save",
      label: (
        <>
          {dict.bank.bankTabSave}
          {matured > 0 && tag("warn", String(matured))}
        </>
      ),
    },
    {
      key: "loan",
      label: (
        <>
          {dict.bank.bankTabLoan}
          {overdue && tag("danger", dict.bank.bankOverdueTag)}
        </>
      ),
    },
    { key: "records", label: dict.bank.bankTabRecords },
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* 站点银行胶囊：运营数字收进弹层，靠右不占首屏 */}
      <div className="flex justify-end">
        <SiteBankPill dict={dict} ov={ov} />
      </div>
      <NetStrip
        dict={dict}
        currency={currency}
        ov={ov}
        dueInterest={dueInterest}
        onJump={setTab}
      />
      <Tabs
        items={tabs.map((t) => ({ key: t.key, label: t.label }))}
        value={tab}
        onChange={(k) => setTab(k as BankTab)}
        label={dict.bank.title}
        idPrefix="bank"
      />
      <TabPanel idPrefix="bank" tabKey="save" hidden={tab !== "save"}>
        <div className="flex flex-col gap-4">
          <DepositPanel
            dict={dict}
            currency={currency}
            ov={ov}
            busy={busy}
            amount={amount}
            setAmount={setAmount}
            term={term}
            setTerm={setTerm}
            demandAmount={demandAmount}
            setDemandAmount={setDemandAmount}
            onDeposit={deposit}
            onDemandIn={demandIn}
            onDemandOut={demandOut}
          />
          {active.length > 0 && (
            <DepositTable
              dict={dict}
              deposits={active}
              penaltyBp={ov.limits.penalty_bp}
              busy={busy}
              onWithdraw={withdraw}
            />
          )}
        </div>
      </TabPanel>
      <TabPanel idPrefix="bank" tabKey="loan" hidden={tab !== "loan"}>
        <LoanPanel
          dict={dict}
          currency={currency}
          ov={ov}
          busy={busy}
          loanAmount={loanAmount}
          setLoanAmount={setLoanAmount}
          loanTerm={loanTerm}
          setLoanTerm={setLoanTerm}
          repayAmount={repayAmount}
          setRepayAmount={setRepayAmount}
          onLoanApply={loanApply}
          onLoanRepay={loanRepay}
          history={loanHistory}
        />
      </TabPanel>
      <TabPanel idPrefix="bank" tabKey="records" hidden={tab !== "records"}>
        <RecordsPanel dict={dict} records={interest} />
      </TabPanel>
    </div>
  );
}
