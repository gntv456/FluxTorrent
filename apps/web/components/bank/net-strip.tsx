"use client";

import { useI18n } from "@/i18n/client";
import type { BankOverview } from "@/lib/data";
import { Badge } from "@/components/ui/badge";

/** 银行净资产条（从 bank-actions.tsx 按域拆出）：首屏唯一焦点。
 *  左侧净资产做大数字 + 一行预估；右侧四个分解项，点哪项切到对应页签。
 *  样式类 .bank-net / .bank-net__cell 在 styles/pages/bank.css，
 *  只读 TIDE 令牌。 */

type Dict = ReturnType<typeof useI18n>["dict"];

export type BankTab = "save" | "loan" | "records";

export const fmtNum = (n: number) => Math.round(n).toLocaleString();

/** 年化万分比 → 百分数字符串：100 → "1%"，80 → "0.8%" */
export const pctFromBp = (bp: number) => {
  const v = bp / 100;
  return `${Number.isInteger(v) ? v : v.toFixed(1).replace(/\.0$/, "")}%`;
};

export function NetStrip({
  dict,
  currency,
  ov,
  dueInterest,
  onJump,
}: {
  dict: Dict;
  currency: string;
  ov: BankOverview;
  /** 在存存单「到期再收利息」合计 */
  dueInterest: number | null;
  onJump: (t: BankTab) => void;
}) {
  const b = dict.bank;
  // 活期日息预估：floor(余额 × 年化bp / 3,650,000)，与 worker 结息同口径
  const dailyDemand = Math.floor(
    (ov.demand.balance * ov.demand.annual_rate_bp) / 3_650_000,
  );
  const hasLoan = ov.loan_outstanding > 0;
  const overdue = ov.loan?.status === "defaulted";
  const cells: {
    tab: BankTab;
    label: string;
    value: string;
    danger?: boolean;
  }[] = [
    {
      tab: "save",
      label: b.sparkBalance.replace("{magic}", ""),
      value: fmtNum(ov.spark_balance),
    },
    {
      tab: "save",
      label: `${b.demandBalance} · ${pctFromBp(ov.demand.annual_rate_bp)}`,
      value: fmtNum(ov.demand.balance),
    },
    {
      tab: "save",
      label: `${b.fixedActive} · ${ov.fixed.active_count}`,
      value: fmtNum(ov.fixed.active_total),
    },
    {
      tab: "loan",
      label: hasLoan
        ? `${b.loanDebt}${overdue ? ` · ${b.loanStatusDefaulted}` : ""}`
        : b.loanDebt,
      value: hasLoan ? fmtNum(ov.loan_outstanding) : b.bankNoDebt,
      danger: hasLoan,
    },
  ];
  return (
    <section aria-label={b.netAsset} className="bank-net">
      <div className="bank-net__wrap">
        <div className="bank-net__main">
          <div className="bank-net__label">{b.netAsset}</div>
          <div className="bank-net__asset num">
            {fmtNum(ov.net_asset)}
            <span className="bank-net__unit">{currency}</span>
          </div>
          <p className="bank-net__est">
            {b.bankEstLine
              .replace("{i}", dueInterest === null ? "—" : fmtNum(dueInterest))
              .replace("{d}", fmtNum(dailyDemand))}
          </p>
        </div>
        <div className="bank-net__grid">
          {cells.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onJump(c.tab)}
              className={
                c.danger
                  ? "bank-net__cell bank-net__cell--danger"
                  : "bank-net__cell"
              }
            >
              <span className="bank-net__label">{c.label}</span>
              <span className="bank-net__num">{c.value}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** 页头「站点银行」胶囊：运营数字收进原生 details 弹层，不占首屏、零 JS 状态 */
export function SiteBankPill({ dict, ov }: { dict: Dict; ov: BankOverview }) {
  const b = dict.bank;
  const healthy = ov.site.settle_healthy;
  const state = healthy ? b.bankSiteHealthy : b.settlePending;
  const rows: [string, string][] = [
    [b.bankSiteDemand, fmtNum(ov.site.demand_total)],
    [b.bankSiteDemandCount, `${ov.site.demand_count}`],
    [b.bankSiteFixed, fmtNum(ov.site.fixed_active_total)],
    [b.bankSiteFixedCount, `${ov.site.fixed_count}`],
    [
      b.bankSiteLoanCount.replace("{n}", String(ov.site.loan_count)),
      fmtNum(ov.site.loan_outstanding_total),
    ],
    [b.bankSiteToday, `${ov.site.today_interest_records}`],
  ];
  return (
    <details className="bank-pill__wrap">
      <summary className="bank-pill" aria-label={b.bankSitePopover}>
        <span aria-hidden>🏦</span>
        {b.bankSitePopover} ·{" "}
        {/* 待运行时不能还是绿的：颜色必须跟着真实状态走 */}
        <span className={healthy ? "bank-pill__ok" : "bank-pill__warn"}>
          {state}
        </span>
      </summary>
      <div className="bank-pop">
        <div className="bank-pop__head">
          {b.bankSitePopover}
          <Badge tone={healthy ? "success" : "warn"} size="sm">
            {state}
          </Badge>
        </div>
        <dl>
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
        {/* 说明按状态分两句：旧文案写死「已完成结息」，与「待运行」自相矛盾 */}
        <p className="bank-pop__next">
          {healthy ? b.bankSiteNext : b.bankSitePendingNote}
        </p>
      </div>
    </details>
  );
}
