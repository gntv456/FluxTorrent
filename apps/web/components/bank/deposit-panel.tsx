"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";
import type { BankOverview } from "@/lib/data";
import { fmtNum, pctFromBp } from "@/components/bank/net-strip";

/** 存款操作区（从 bank-actions-deposit.tsx 重写）：左「利率与存期」表、
 *  右「存入」表单，两栏联动——点利率表哪一行，表单就选哪一档。
 *  - 利率表把活期与 5 档定期放进同一张表，一眼比较长短存收益。
 *  - 金额快捷片 + 实时「到期本息」，存之前就知道能拿多少。
 *  - 提前支取手续费按本单实算，不再只写一句笼统规则。
 *  样式类 .bank-* 见 styles/pages/bank.css。 */

type Dict = ReturnType<typeof useI18n>["dict"];
export const TERMS = [7, 30, 90, 180, 365];
const QUICK = [
  ["100,000", 100_000],
  ["500,000", 500_000],
  ["1,000,000", 1_000_000],
] as const;

/** 全期利息（向下取整），与 api economy::maturity_interest_with_rules 同口径 */
export const termYield = (amount: number, rate: number, days: number) =>
  Math.floor((amount * rate * days) / 365);

const pct = (r: number) => `${(r * 100).toFixed(1).replace(/\.0$/, "")}%`;

/** 金额行的 label（整行可点、聚焦输入框）；tapx-row 在手机上把可点高补到 32px */
const AMOUNT_LABEL_CLS = "tapx-row mt-3 flex justify-between text-xs text-sub";

export function DepositPanel({
  dict,
  currency,
  ov,
  busy,
  amount,
  setAmount,
  term,
  setTerm,
  demandAmount,
  setDemandAmount,
  onDeposit,
  onDemandIn,
  onDemandOut,
}: {
  dict: Dict;
  currency: string;
  ov: BankOverview;
  busy: boolean;
  amount: string;
  setAmount: (v: string) => void;
  term: number;
  setTerm: (v: number) => void;
  demandAmount: string;
  setDemandAmount: (v: string) => void;
  onDeposit: () => void;
  onDemandIn: () => void;
  onDemandOut: () => void;
}) {
  const b = dict.bank;
  const [mode, setMode] = useState<"fixed" | "demand">("fixed");
  const valid = (v: number) => Number.isSafeInteger(v) && v > 0;
  const n = valid(Number(amount)) ? Number(amount) : 0;
  const dn = valid(Number(demandAmount)) ? Number(demandAmount) : 0;
  const rateOf = (t: number) =>
    ov.fixed_rates.find((f) => f.term_days === t)?.annual_rate ?? 0;
  const rate = rateOf(term);
  const matures = new Date(Date.now() + term * 86_400_000);
  const pen = Math.floor((n * ov.limits.penalty_bp) / 10_000);
  const available = ov.spark_balance;
  const cap = Math.min(available, ov.limits.max_deposit || available);
  const demandAnnual = pctFromBp(ov.demand.annual_rate_bp);
  const demandDaily = Math.floor(
    (1_000_000 * ov.demand.annual_rate_bp) / 3_650_000,
  );
  const fill = (v: number) => setAmount(String(Math.min(v, cap)));
  const fine = b.bankFixedFine
    .replace("{min}", fmtNum(ov.limits.min_deposit))
    .replace("{max}", fmtNum(ov.limits.max_deposit))
    .replace("{magic}", currency)
    .replace("{p}", pctFromBp(ov.limits.penalty_bp))
    .replace("{pen}", fmtNum(pen));

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.45fr_1fr]">
      {/* 左：利率与存期 */}
      <section className="bank-card">
        <div className="bank-card__head">
          <h2 className="bank-card__title">{b.bankRatesTitle}</h2>
          <span className="bank-card__aux">{b.bankRatesNote}</span>
        </div>
        <table className="bank-rates">
          <thead>
            <tr>
              <th scope="col">{b.depositService}</th>
              <th scope="col">{b.bankRateCol}</th>
              <th scope="col">{b.bankExampleCol}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              aria-selected={mode === "demand"}
              onClick={() => setMode("demand")}
            >
              <td className="bank-rates__term">{b.demandTitle}</td>
              <td className="bank-rates__rate">{demandAnnual}</td>
              <td className="bank-rates__earn">
                {b.bankPerDay.replace("{n}", fmtNum(demandDaily))}
              </td>
            </tr>
            <tr aria-hidden>
              <td colSpan={3} className="bank-rates__div" />
            </tr>
            {TERMS.map((t) => {
              const r = rateOf(t);
              const on = mode === "fixed" && term === t;
              return (
                <tr
                  key={t}
                  aria-selected={on}
                  onClick={() => {
                    setMode("fixed");
                    setTerm(t);
                  }}
                >
                  <td className="bank-rates__term">
                    {b.termDays.replace("{n}", String(t))}
                  </td>
                  <td className="bank-rates__rate">{pct(r)}</td>
                  <td className="bank-rates__earn">
                    {fmtNum(termYield(1_000_000, r, t))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="bank-note mt-2">{b.bankRatesHint}</p>
      </section>

      {/* 右：存入表单 */}
      <section className="bank-card">
        <div
          role="tablist"
          aria-label={b.depositService}
          className="tide-tabs grid grid-cols-2"
        >
          {(["fixed", "demand"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className="tide-tab"
              onClick={() => setMode(m)}
            >
              {m === "fixed" ? b.bankFixedShort : b.bankDemandShort}
            </button>
          ))}
        </div>

        {mode === "fixed" ? (
          <>
            <label className={AMOUNT_LABEL_CLS} htmlFor="bank-fixed">
              {b.amountPlaceholder}
              <span className="font-bold text-[var(--sky-text)]">
                {b.bankAvailable.replace("{n}", fmtNum(available))}
              </span>
            </label>
            <input
              id="bank-fixed"
              type="number"
              disabled={busy}
              min={ov.limits.min_deposit}
              max={cap}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="bank-input mt-1.5"
            />
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {QUICK.map(([label, v]) => (
                <button
                  key={v}
                  disabled={busy || cap <= 0}
                  type="button"
                  aria-pressed={n === v}
                  className="bank-chip"
                  onClick={() => fill(v)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                disabled={busy || cap <= 0}
                aria-pressed={cap > 0 && n === cap}
                className="bank-chip"
                onClick={() => fill(available)}
              >
                {b.bankAll}
              </button>
            </div>
            <p className="mt-3 text-xs text-sub">{b.bankTermLabel}</p>
            <div className="mt-1.5 grid grid-cols-5 gap-1.5">
              {TERMS.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={term === t}
                  className="bank-term"
                  onClick={() => setTerm(t)}
                >
                  <b>{t}</b>
                  {pct(rateOf(t))}
                </button>
              ))}
            </div>
            <div className="bank-sum mt-3">
              {/* 左：到期日（小字）在上、口径（主文案）在下；右：本息大数字 */}
              <span>
                <span className="bank-sum__date">
                  {b.bankMaturesOn.replace("{d}", matures.toLocaleDateString())}
                </span>
                {b.bankDueTotal}
              </span>
              <b className="bank-sum__value">
                {fmtNum(n + termYield(n, rate, term))}
              </b>
            </div>
            <button
              type="button"
              disabled={busy || !n || n < ov.limits.min_deposit || n > cap}
              onClick={onDeposit}
              className="bank-btn mt-3"
            >
              {b.bankConfirmDeposit}
            </button>
            <p className="bank-note mt-2.5">{fine}</p>
          </>
        ) : (
          <>
            <p className="mt-3 text-[0.8125rem]">
              <span className="num font-bold text-ink">
                {fmtNum(ov.demand.balance)}
              </span>{" "}
              <span className="text-sub">
                {currency} · {b.bankDemandAnnual.replace("{r}", demandAnnual)}
              </span>
            </p>
            <label htmlFor="bank-demand"
              className="mt-3 block text-xs text-sub">
              {b.demandAmount}
            </label>
            <input
              id="bank-demand"
              disabled={busy}
              type="number"
              min={1}
              inputMode="numeric"
              value={demandAmount}
              onChange={(e) => setDemandAmount(e.target.value)}
              className="bank-input mt-1.5"
            />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy || !dn || dn < ov.limits.min_demand ||
                  dn > available}
                onClick={onDemandIn}
                className="bank-btn"
              >
                {b.demandIn}
              </button>
              <button
                type="button"
                disabled={busy || !dn || dn > ov.demand.balance}
                onClick={onDemandOut}
                className="bank-btn bank-btn--ghost"
              >
                {b.demandOut}
              </button>
            </div>
            <p className="bank-note mt-2.5">
              {b.demandRule
                .replace("{min}", fmtNum(ov.limits.min_demand))
                .replace("{magic}", currency)}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
