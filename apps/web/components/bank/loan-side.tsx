"use client";

import { useI18n } from "@/i18n/client";
import type { BankLoanHistoryItem, BankOverview } from "@/lib/data";
import { Badge } from "@/components/ui/badge";
import { fmtNum } from "@/components/bank/net-strip";

/** 贷款页右栏：额度、可借范围、贷款历史（从 loan-panel.tsx 拆出，
 *  守 300 行门禁）。样式类 .bank-kv / .bank-list 见 styles/pages/bank.css。 */

type Dict = ReturnType<typeof useI18n>["dict"];

export function LoanSide({
  dict,
  ov,
  hasLoan,
  history,
}: {
  dict: Dict;
  ov: BankOverview;
  hasLoan: boolean;
  history: BankLoanHistoryItem[];
}) {
  const b = dict.bank;
  const settled = history.filter((l) => l.status === "paid").length;
  const tone = (s: string) =>
    s === "paid" ? "success" : s === "defaulted" ? "danger" : "warn";
  const status = (s: string) =>
    s === "paid"
      ? b.loanStatusPaid
      : s === "defaulted"
        ? b.loanStatusDefaulted
        : b.loanStatusActive;
  return (
    <section className="bank-card">
      <h2 className="bank-card__title">{b.loanHistoryTitle}</h2>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="bank-kv">
          <div className="bank-kv__k">{b.bankLoanQuota}</div>
          <div className="bank-kv__v">
            {hasLoan ? fmtNum(0) : fmtNum(ov.max_loan)}
          </div>
          {hasLoan && (
            <div className="mt-1 text-xs text-sub">{b.bankLoanBlocked}</div>
          )}
        </div>
        <div className="bank-kv">
          <div className="bank-kv__k">{b.bankLoanRange}</div>
          <div className="bank-kv__v bank-kv__v--sm">
            {fmtNum(ov.limits.min_loan)} ~ {fmtNum(ov.max_loan)}
          </div>
        </div>
      </div>
      <p className="bank-note mt-2">{b.loanOverdueNote}</p>
      {history.length === 0 ? (
        <p className="bank-note mt-3">{b.bankLoanNone}</p>
      ) : (
        <ul className="bank-list">
          {history.map((l) => (
            <li key={l.id}>
              <span className="min-w-0">
                <span className="num font-bold text-ink">
                  {fmtNum(l.amount)}
                </span>{" "}
                <span className="text-xs text-sub">
                  · {b.termDays.replace("{n}", String(l.term_days))} ·{" "}
                  {(l.annual_rate_bp / 100).toFixed(1).replace(/\.0$/, "")}%
                </span>
              </span>
              <Badge tone={tone(l.status)} size="sm">
                {status(l.status)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {settled > 0 && (
        <p className="bank-note mt-2">
          {b.bankLoanHistoryN.replace("{n}", String(settled))}
        </p>
      )}
    </section>
  );
}
