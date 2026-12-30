"use client";

import { useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { useBankData } from "@/components/bank/use-bank-data";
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

// 银行系统（2026-12-08 重设计）：净资产条 → 三页签（存款 / 贷款 / 记录）。
// 本文件只管状态与动作；展示拆在 components/bank/*。
// 重设计前是「站点横幅 + 6 格资产 + 2 面板 + 3 张无限长列表」全部平铺，
// 存单多的人（现网最多 100 笔）要滚十几屏才找到操作入口。

export function BankCard() {
  const { dict, currency } = useI18n();
  const { data, busy, act, transfer } = useBankData();
  const [tab, setTab] = useState<BankTab>("save");
  const [amount, setAmount] = useState("");
  const [term, setTerm] = useState(365);
  const [demandAmount, setDemandAmount] = useState("");
  const [loanAmount, setLoanAmount] = useState("");
  const [loanTerm, setLoanTerm] = useState(30);
  const [repayAmount, setRepayAmount] = useState("");

  const deposit = () =>
    act(async () => {
      await transfer("deposit", {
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
      type Receipt = { paid: number; penalty: number; matured: boolean };
      const r = await api.post<Receipt>(
        "/api/v1/bank/withdraw",
        { deposit_id: depositId },
      );
      const paid = dict.review.bankWithdrawOk
        .replace("{n}", fmtNum(r.paid))
        .replace("{magic}", currency);
      return r.matured ? paid
        : paid + " · " + dict.bank.penaltyTaken
            .replace("{n}", fmtNum(r.penalty))
            .replace("{magic}", currency);
    });
  const demandIn = () =>
    act(async () => {
      await transfer("demand/deposit", {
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
      await transfer("demand/withdraw", {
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
        const r = await transfer<{
          paid: number;
          principal: number;
          interest: number;
          settled: boolean;
        }>("loan/repay", { amount: partial });
        setRepayAmount("");
        if (r.settled) {
          return dict.bank.repaid
            .replace("{n}", fmtNum(r.paid))
            .replace("{magic}", currency);
        }
        return dict.bank.repaidPartial
          .replace("{p}", fmtNum(r.principal))
          .replace("{i}", fmtNum(r.interest))
          .replace("{n}", fmtNum(r.paid))
          .replace("{magic}", currency);
      }
      const r = await transfer<{ paid: number }>("loan/repay", {});
      setRepayAmount("");
      return dict.bank.repaid
        .replace("{n}", fmtNum(r.paid))
        .replace("{magic}", currency);
    });

  if (!data) {
    return <p role="status" className="bank-note">{dict.common.loading}</p>;
  }
  const { ov, deposits, loanHistory, interest } = data;
  const retry = (
    <div role="alert" className="bank-error">
      <p>{dict.common.loadFailed}</p>
      <button type="button" disabled={busy} className="bank-error__btn"
        onClick={() => void act()}>
        {dict.common.retry}
      </button>
    </div>
  );
  if (!ov) return retry;
  const active = deposits?.filter((d) => d.status === 0) ?? [];
  const dueInterest = deposits && active.reduce((s, d) => s + d.interest, 0);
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
          {!deposits && retry}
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
        {!loanHistory && retry}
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
        {interest ? <RecordsPanel dict={dict} records={interest} /> : retry}
      </TabPanel>
    </div>
  );
}
