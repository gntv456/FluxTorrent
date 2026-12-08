"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";
import type { BankDeposit } from "@/lib/data";
import { Badge } from "@/components/ui/badge";
import { fmtNum } from "@/components/bank/net-strip";

/** 我的存单表（从 bank-actions-parts.tsx 的 DepositRow 演化）。
 *  关键改动（2026-12-08 重设计）：
 *  - 利息拆成「存期内已发 / 到期再收」两列。旧版只有一列「到期利息」，
 *    而重算后老单该值恒为 0（利息已在存期内发完），用户看到「利息 0」
 *    以为利息没了——全站 585 笔里 362 笔是这个状态。
 *  - 到期未结清的排最前并高亮；默认只显 5 笔，可展开。
 *  - 已结清的不再显示支取按钮。
 *  样式类 .bank-table / .bank-progress / .bank-more 见 styles/pages/bank.css。 */

type Dict = ReturnType<typeof useI18n>["dict"];
const DAY = 86_400_000;
const PEAK = 5;

/** 存期进度 0~100 */
export function depositProgress(d: BankDeposit, now = Date.now()) {
  const start = new Date(d.start_at).getTime();
  const end = new Date(d.maturity_at).getTime();
  if (!(end > start)) return 100;
  return Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
}

/** 提前支取手续费（与 api economy::early_penalty 同口径，向下取整） */
export const earlyPenaltyOf = (amount: number, penaltyBp: number) =>
  Math.floor((amount * penaltyBp) / 10_000);

const matureTime = (d: BankDeposit) => new Date(d.maturity_at).getTime();

export function DepositTable({
  dict,
  deposits,
  penaltyBp,
  busy,
  onWithdraw,
}: {
  dict: Dict;
  /** 在存存单（已按到期日升序） */
  deposits: BankDeposit[];
  penaltyBp: number;
  busy: boolean;
  onWithdraw: (id: number) => void;
}) {
  const b = dict.bank;
  const [open, setOpen] = useState(false);
  const now = Date.now();
  const matured = deposits.filter((d) => matureTime(d) <= now).length;
  const [visible, hidden] = [deposits.slice(0, PEAK), deposits.slice(PEAK)];
  const principal = deposits.reduce((s, d) => s + d.amount, 0);
  const paid = deposits.reduce((s, d) => s + d.paid_interest, 0);
  const due = deposits.reduce((s, d) => s + d.interest, 0);
  const row = (d: BankDeposit) => {
    const isDue = matureTime(d) <= now;
    const pct = depositProgress(d, now);
    const daysLeft = Math.max(0, Math.ceil((matureTime(d) - now) / DAY));
    const pen = earlyPenaltyOf(d.amount, penaltyBp);
    const rate = (d.rate * 100).toFixed(1).replace(/\.0$/, "");
    const left = isDue
      ? b.matured
      : b.daysLeft.replace("{n}", String(daysLeft));
    return (
      <tr key={d.id} className={isDue ? "is-due" : undefined}>
        <td>
          <span className="bank-table__id">#{d.id}</span>
          {b.termDays.replace("{n}", String(d.term_days))}
          {/* 进度列在窄屏省略，剩余天数挪到这里（决定何时能取，不能丢） */}
          <span className="bank-table__left">{left}</span>
        </td>
        <td className="bank-table__amt" data-label={b.bankPrincipalCol}>
          {fmtNum(d.amount)}
        </td>
        <td className="bank-table__opt">{rate}%</td>
        <td data-label={b.maturity}>
          {new Date(d.maturity_at).toLocaleDateString()}
        </td>
        <td className="text-sub" data-label={b.bankPaidInterest}>
          {d.paid_interest > 0 ? fmtNum(d.paid_interest) : "—"}
        </td>
        <td
          className={`bank-table__due${d.interest > 0 ? "" : " is-note"}`}
          data-label={b.bankDueInterest}
        >
          {d.interest > 0 ? fmtNum(d.interest) : b.bankInterestDone}
        </td>
        <td className="bank-table__opt">
          <span className="bank-progress">
            <span
              className="bank-progress__bar"
              role="img"
              aria-label={`${b.bankProgress} ${Math.round(pct)}%`}
            >
              <span
                className={`bank-progress__fill${isDue ? " is-done" : ""}`}
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="text-xs text-sub">{left}</span>
          </span>
        </td>
        <td>
          <WithdrawButton
            isDue={isDue}
            busy={busy}
            label={b.bankDepositNow}
            tip={b.bankWithdrawWithPenalty.replace("{n}", fmtNum(pen))}
            onClick={() => onWithdraw(d.id)}
          />
        </td>
      </tr>
    );
  };
  // 列定义只写一份：表头与单元格共用，加列/隐藏列不会错位。
  // opt = 窄屏可省的列（利率在上方利率表里已有；进度条的「剩 N 天」以文字保留）
  const head = [
    { label: b.depositService },
    { label: b.bankPrincipalCol },
    { label: b.bankRateCol, opt: true },
    { label: b.maturity },
    { label: b.bankPaidInterest },
    { label: b.bankDueInterest },
    { label: b.bankProgress, opt: true },
    { label: b.withdraw },
  ];
  return (
    <div className="bank-panel">
      <div className="bank-panel__head">
        <h2 className="bank-card__title bank-panel__title">
          {b.bankMyDeposits}
          {matured > 0 && (
            <Badge tone="warn" size="sm">
              {b.bankDueSoon.replace("{n}", String(matured))}
            </Badge>
          )}
        </h2>
        <span className="bank-card__aux">{b.bankSignoutTip}</span>
      </div>
      <div className="bank-panel__scroll">
        <table className="bank-table">
          <thead>
            <tr>
              {head.map((h) => (
                <th
                  key={h.label}
                  scope="col"
                  className={h.opt ? "bank-table__opt" : undefined}
                >
                  {h.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{visible.map(row)}</tbody>
          {open && hidden.length > 0 && <tbody>{hidden.map(row)}</tbody>}
        </table>
      </div>
      {hidden.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="bank-more"
        >
          {open
            ? b.bankShowLess
            : b.bankShowAll.replace("{n}", String(deposits.length))}
        </button>
      )}
      <div className="bank-table__foot">
        <span className="flex flex-wrap gap-x-5 gap-y-1">
          <span>
            {b.bankInDeposit
              .replace("{n}", String(deposits.length))
              .replace("{p}", fmtNum(principal))}
          </span>
          <span>
            {b.bankPaidInterest} <b>{fmtNum(paid)}</b>
          </span>
          <span>
            {b.bankDueInterest} <b>{fmtNum(due)}</b>
          </span>
        </span>
      </div>
    </div>
  );
}

/** 支取按钮：已到期=实心引导，未到期=文字钮（手续费写在按钮上，不藏在 title 里） */
function WithdrawButton({
  isDue,
  busy,
  label,
  tip,
  onClick,
}: {
  isDue: boolean;
  busy: boolean;
  label: string;
  tip: string;
  onClick: () => void;
}) {
  if (isDue) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={onClick}
        className="bank-btn--danger-ghost bank-panel__btn"
      >
        {label}
      </button>
    );
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="bank-panel__btn bank-panel__btn--text"
    >
      {tip}
    </button>
  );
}
