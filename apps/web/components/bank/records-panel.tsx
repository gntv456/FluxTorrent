"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";
import type { BankInterestRecord } from "@/lib/data";
import { fmtNum } from "@/components/bank/net-strip";

/** 利息流水（从 bank-actions.tsx 的内联列表拆出）。
 *  修两个现存错误：
 *  - 贷款计提在库里是负数（你欠的利息），旧版无条件写「+」，
 *    读起来像白拿了钱。现按符号显示：正数绿色 +，负数红色 −。
 *  - kind='loan_penalty'（逾期罚息，0048 建表即有）此前不在前端的
 *    查表里，命中即整页崩。现归到「贷款」类显示，未知 kind 也有兜底。
 *  按日分组，支持类型筛选；默认只显最近 3 天，可展开。 */

type Dict = ReturnType<typeof useI18n>["dict"];
type Kind = BankInterestRecord["kind"];
type Filter = Kind | "all";

/** 流水种类 → 筛选分组与图标 */
const GROUP: Record<Kind, { filter: Filter; emoji: string }> = {
  demand: { filter: "demand", emoji: "💧" },
  fixed: { filter: "fixed", emoji: "📈" },
  loan: { filter: "loan", emoji: "🧾" },
  loan_penalty: { filter: "loan", emoji: "🧾" },
};
const FALLBACK = { filter: "loan" as Filter, emoji: "🧾" };

const dayKey = (iso: string) => iso.slice(0, 10);

export function RecordsPanel({
  dict,
  records,
}: {
  dict: Dict;
  records: BankInterestRecord[];
}) {
  const b = dict.bank;
  const [kind, setKind] = useState<Filter>("all");
  const [open, setOpen] = useState(false);
  const groupOf = (k: Kind) => GROUP[k] ?? FALLBACK;
  const filtered =
    kind === "all"
      ? records
      : records.filter((r) => groupOf(r.kind).filter === kind);
  // 接口按 calc_date DESC 返回；按天分组保持顺序
  const days: [string, BankInterestRecord[]][] = [];
  for (const r of filtered) {
    const k = dayKey(r.calc_date);
    const last = days[days.length - 1];
    if (last && last[0] === k) last[1].push(r);
    else days.push([k, [r]]);
  }
  const shown = open ? days : days.slice(0, 3);
  // 合计跟着筛选走（旧口径恒按全量算：筛「贷款」后列表空了、合计仍是全部的数）。
  // 注意接口只返回最近 50 条，所以这是「所列合计」而不是账户累计。
  const net = filtered.reduce((s, r) => s + r.amount, 0);
  const noRecordsAtAll = records.length === 0;
  const today = dayKey(new Date().toISOString());
  const yst = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const dayLabel = (k: string) =>
    k === today ? b.bankToday : k === yst ? b.bankYesterday : k;
  const filters: [Filter, string][] = [
    ["all", b.bankFilterAll],
    ["demand", b.kindDemand],
    ["fixed", b.kindFixed],
    ["loan", b.kindLoan],
  ];
  const kindLabel = (k: string) =>
    k === "demand"
      ? b.kindDemand
      : k === "fixed"
        ? b.kindFixed
        : k === "loan_penalty"
          ? b.kindLoanPenalty
          : b.kindLoan;

  return (
    <section className="bank-panel">
      <div className="bank-panel__head">
        <h2 className="bank-card__title">{b.interestRecordsTitle}</h2>
        <div
          role="group"
          aria-label={b.bankFilterAll}
          className="flex flex-wrap gap-1.5"
        >
          {filters.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className="bank-filter"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="bank-panel__empty">
          {/* 两种空态分开说：从没有过记录 ≠ 当前筛选条件下没有 */}
          {noRecordsAtAll ? b.bankRecordsNone : b.bankRecordsEmpty}
        </p>
      ) : (
        shown.map(([k, rows]) => (
          <div key={k}>
            <div className="bank-day">{dayLabel(k)}</div>
            <ul>
              {rows.map((r) => {
                const pos = r.amount >= 0;
                const g = groupOf(r.kind);
                return (
                  <li key={r.id} className="bank-rec">
                    <span className="bank-rec__main">
                      <span
                        aria-hidden
                        className={`bank-rec__icon bank-rec__icon--${g.filter}`}
                      >
                        {g.emoji}
                      </span>
                      <span className="bank-rec__kind">
                        {kindLabel(r.kind)}
                      </span>
                    </span>
                    <span className={`bank-rec__amt${pos ? "" : " is-neg"}`}>
                      {/* 贷款计提/罚息为负：如实显示 −，不再伪装成收入 */}
                      {pos ? "+" : "−"}
                      {fmtNum(Math.abs(r.amount))}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
      <div className="bank-panel__foot">
        <span>
          {b.bankRecordsSubtotal}{" "}
          <b className={net < 0 ? "is-neg" : undefined}>
            {net >= 0 ? "+" : "−"}
            {fmtNum(Math.abs(net))}
          </b>
        </span>
        {days.length > 3 && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="bank-panel__more"
          >
            {open
              ? b.bankShowLess
              : b.bankShowDays.replace("{n}", String(days.length))}
          </button>
        )}
      </div>
      <p className="bank-panel__tip">{b.bankRecordLoanNeg}</p>
    </section>
  );
}
