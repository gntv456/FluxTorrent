"use client";

import { useI18n } from "@/i18n/client";
import type { BankLoanHistoryItem, BankOverview } from "@/lib/data";
import { Badge } from "@/components/ui/badge";
import { fmtNum, pctFromBp } from "@/components/bank/net-strip";
import { LoanSide } from "@/components/bank/loan-side";

/** 贷款页签（从 bank-actions-loan.tsx 重写）。
 *  有贷：还款卡置顶（逾期时红色警示 + 应结清大数字），右侧额度与历史。
 *  无贷：额度说明 + 申请表单。
 *  自 0554 起贷款按年化计息，界面只说「年利率」，不再出现日利率。
 *  样式类 .bank-alert / .bank-kv / .bank-list 见 styles/pages/bank.css。 */

type Dict = ReturnType<typeof useI18n>["dict"];
const TERMS = [7, 30, 90, 180, 365];
const DAY = 86_400_000;

export function LoanPanel({
  dict,
  currency,
  ov,
  busy,
  loanAmount,
  setLoanAmount,
  loanTerm,
  setLoanTerm,
  repayAmount,
  setRepayAmount,
  onLoanApply,
  onLoanRepay,
  history,
}: {
  dict: Dict;
  currency: string;
  ov: BankOverview;
  busy: boolean;
  loanAmount: string;
  setLoanAmount: (v: string) => void;
  loanTerm: number;
  setLoanTerm: (v: number) => void;
  repayAmount: string;
  setRepayAmount: (v: string) => void;
  onLoanApply: () => void;
  onLoanRepay: (partial?: number) => void;
  history: BankLoanHistoryItem[] | null;
}) {
  const loan = ov.loan;
  const overdue = loan?.status === "defaulted";
  const payoff = loan ? loan.remaining + loan.accrued_interest : 0;
  const dueIn = loan
    ? Math.ceil((new Date(loan.due_at).getTime() - Date.now()) / DAY)
    : 0;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
      {loan ? (
        <RepayCard
          dict={dict}
          overdue={!!overdue}
          payoff={payoff}
          dueIn={dueIn}
          loanAmount={loan.remaining}
          loanInterest={loan.accrued_interest}
          termDays={loan.term_days}
          annualBp={loan.annual_rate_bp}
          repayAmount={repayAmount}
          setRepayAmount={setRepayAmount}
          busy={busy}
          onLoanRepay={onLoanRepay}
        />
      ) : (
        <ApplyCard
          dict={dict}
          currency={currency}
          ov={ov}
          busy={busy}
          loanAmount={loanAmount}
          setLoanAmount={setLoanAmount}
          loanTerm={loanTerm}
          setLoanTerm={setLoanTerm}
          onLoanApply={onLoanApply}
        />
      )}
      {history && (
        <LoanSide dict={dict} ov={ov} hasLoan={!!loan} history={history} />
      )}
    </div>
  );
}

/** 有贷：还款卡。逾期转红色警示并标 role=alert */
function RepayCard({
  dict,
  overdue,
  payoff,
  dueIn,
  loanAmount,
  loanInterest,
  termDays,
  annualBp,
  repayAmount,
  setRepayAmount,
  busy,
  onLoanRepay,
}: {
  dict: Dict;
  overdue: boolean;
  payoff: number;
  dueIn: number;
  loanAmount: number;
  loanInterest: number;
  termDays: number;
  annualBp: number;
  repayAmount: string;
  setRepayAmount: (v: string) => void;
  busy: boolean;
  onLoanRepay: (partial?: number) => void;
}) {
  const b = dict.bank;
  const tone = overdue ? "danger" : "warn";
  const partialN = Number(repayAmount) || 0;
  const term = b.termDays.replace("{n}", String(termDays));
  const annual = `${b.loanRateAnnual} ${pctFromBp(annualBp)}`;
  return (
    <section className="bank-card">
      <div className="bank-card__head">
        <h2 className="bank-card__title bank-panel__title">
          {b.loanService}
          <Badge tone={tone} size="sm">
            {overdue ? b.loanStatusDefaulted : b.loanStatusActive}
          </Badge>
        </h2>
        <span className="bank-card__aux">
          {term} · {annual}
        </span>
      </div>
      <div
        role={overdue ? "alert" : undefined}
        className={`bank-alert mt-3${overdue ? " is-overdue" : ""}`}
      >
        <div className="min-w-0">
          <div className="bank-alert__title">
            {overdue
              ? b.loanStatusDefaulted
              : b.dueIn.replace("{n}", String(Math.max(0, dueIn)))}
          </div>
          <div className="bank-alert__desc">
            {/* 逾期与未逾期是两种增长方式：未逾期随每日计息；逾期后每日加计
                的是罚息（且此前并入本金的罚息已含在剩余欠款里），不能混说 */}
            {(overdue ? b.loanPayoffNoteOverdue : b.loanPayoffNote)
              .replace("{p}", fmtNum(loanAmount))
              .replace("{i}", fmtNum(loanInterest))}
          </div>
        </div>
        <div className="bank-alert__amount">{fmtNum(payoff)}</div>
      </div>
      <label htmlFor="bank-repay" className="bank-form__label mt-3">
        {b.repayAmount}
        <span>{b.repayPartialNote}</span>
      </label>
      <input
        id="bank-repay"
        disabled={busy}
        type="number"
        min={1}
        max={payoff}
        inputMode="numeric"
        value={repayAmount}
        onChange={(e) => setRepayAmount(e.target.value)}
        className="bank-input mt-1.5"
      />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy || !Number.isSafeInteger(partialN) ||
            partialN <= 0 || partialN > payoff}
          onClick={() => onLoanRepay(partialN)}
          className="bank-btn bank-btn--ghost"
        >
          {b.repayPartial}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onLoanRepay()}
          className="bank-btn"
        >
          {b.repayAll}
        </button>
      </div>
      <p className="bank-note mt-2.5">{b.loanOverdueNote}</p>
    </section>
  );
}

/** 无贷：额度说明 + 申请表单 */
function ApplyCard({
  dict,
  currency,
  ov,
  busy,
  loanAmount,
  setLoanAmount,
  loanTerm,
  setLoanTerm,
  onLoanApply,
}: {
  dict: Dict;
  currency: string;
  ov: BankOverview;
  busy: boolean;
  loanAmount: string;
  setLoanAmount: (v: string) => void;
  loanTerm: number;
  setLoanTerm: (v: number) => void;
  onLoanApply: () => void;
}) {
  const b = dict.bank;
  const n = Number(loanAmount) || 0;
  const annualOf = (t: number) =>
    ov.loan_rates.find((f) => f.term_days === t)?.annual_rate_bp ?? 1800;
  return (
    <section className="bank-card">
      <h2 className="bank-card__title">{b.loanApply}</h2>
      <p className="bank-sum mt-3">
        <span>{b.bankLoanQuota}</span>
        <b className="bank-sum__value">{fmtNum(ov.max_loan)}</b>
      </p>
      <label htmlFor="bank-loan" className="bank-form__label mt-3">
        {b.loanAmount}
      </label>
      <input
        id="bank-loan"
        disabled={busy}
        type="number"
        min={ov.limits.min_loan}
        max={ov.max_loan}
        inputMode="numeric"
        value={loanAmount}
        onChange={(e) => setLoanAmount(e.target.value)}
        className="bank-input mt-1.5"
      />
      <p className="bank-note mt-3">{b.bankTermLabel}</p>
      <div className="mt-1.5 grid grid-cols-5 gap-1.5">
        {TERMS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={loanTerm === t}
            onClick={() => setLoanTerm(t)}
            className="bank-term"
          >
            <b>{t}</b>
            {pctFromBp(annualOf(t))}
          </button>
        ))}
      </div>
      <div className="bank-sum mt-3">
        <span>{b.termDays.replace("{n}", String(loanTerm))}</span>
        <b className="bank-sum__value bank-sum__value--loan">+{fmtNum(n)}</b>
      </div>
      <button
        type="button"
        disabled={busy || !Number.isSafeInteger(n) ||
          n < Math.max(1, ov.limits.min_loan) || n > ov.max_loan}
        onClick={onLoanApply}
        className="bank-btn mt-3"
      >
        {b.loanApply}
      </button>
      <p className="bank-note mt-2.5">
        {b.loanRule
          .replace("{min}", fmtNum(ov.limits.min_loan))
          .replace("{max}", fmtNum(ov.max_loan))
          .replace("{magic}", currency)}
      </p>
    </section>
  );
}
