"use client";

import { useI18n } from "@/i18n/client";
import { OverviewMember, MemberRowActions } from "./admin-jixiao-members";
import { EmptyState } from "@/components/ui/empty-state";

/** 考核总览双表（绩效完善批拆件，守 admin-jixiao 行数门）。
 *  从 admin-jixiao.tsx 按域外移：岗位聚合表 + 成员明细表。
 *  metrics 快照列：核心四项简显（title 悬浮留全文）。 */

export interface OverviewType {
  type_id: number;
  name: string;
  base_pay: number;
  assigned: number;
  qualified: number;
  failed: number;
  pending: number;
  payroll_total: number;
}

export function OverviewTables({
  types,
  members,
  typeName,
}: {
  types: OverviewType[];
  members: OverviewMember[];
  typeName: (tid: number) => string;
}) {
  const { dict } = useI18n();
  const at = dict.adminJixiao;
  return (
    <>
      <table className="nexus-table text-xs">
        <thead>
          <tr>
            <th scope="col" className="colhead">{at.thType}</th>
            <th scope="col" className="colhead">{at.thBasePay}</th>
            <th scope="col" className="colhead">{at.thAssigned}</th>
            <th scope="col" className="colhead">{at.thQualified}</th>
            <th scope="col" className="colhead">{at.thFailed}</th>
            <th scope="col" className="colhead">{at.thPending}</th>
            <th scope="col" className="colhead">{at.thPayrollTotal}</th>
          </tr>
        </thead>
        <tbody>
          {types.map((t) => (
            <tr key={t.type_id}>
              <td className="font-bold">{t.name}</td>
              <td className="num">{t.base_pay}</td>
              <td className="num">{t.assigned}</td>
              <td className="num">{t.qualified}</td>
              <td className="num">{t.failed}</td>
              <td className="num">{t.pending}</td>
              <td className="num">{t.payroll_total}</td>
            </tr>
          ))}
          {types.length === 0 && (
            <tr>
              <td colSpan={7} className="py-2">
                <EmptyState title={at.typesEmpty} compact />
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <table className="nexus-table text-xs">
        <thead>
          <tr>
            <th scope="col" className="colhead">{at.thType}</th>
            <th scope="col" className="colhead">{at.thUser}</th>
            <th scope="col" className="colhead">{at.thStatus}</th>
            <th scope="col" className="colhead">{at.thPay}</th>
            <th scope="col" className="colhead">{at.thBonus}</th>
            <th scope="col" className="colhead">{at.thMetrics}</th>
            <th scope="col" className="colhead text-right">
              {at.thActions}
            </th>
          </tr>
        </thead>
        <tbody>
          {members.map((m, i) => (
            <tr key={i}>
              <td>{typeName(m.type_id)}</td>
              <td>
                <a className="text-sky underline" href={`/users/${m.user_id}`}>
                  {m.username}
                </a>
              </td>
              <td>{at.statusLabels[String(m.status)] ?? m.status}</td>
              {/* 未结算行显示缺省实发额（定薪优先，回落底薪）；已结算行显示实发 */}
              <td className="num">
                {m.status === 0
                  ? (m.due ?? m.amount ?? "—")
                  : (m.amount ?? "—")}
              </td>
              <td className="num">{m.bonus ?? "—"}</td>
              <td
                className="max-w-[320px] truncate font-mono text-sub"
                title={
                  Object.keys(m.metrics_at_settle).length
                    ? JSON.stringify(m.metrics_at_settle)
                    : undefined
                }
              >
                {Object.keys(m.metrics_at_settle).length
                  ? // 核心四项简显（绩效完善批）：全文悬浮可见
                    ["seed_hours", "uploads", "seed_size_tb", "ops"]
                    .filter((k) => m.metrics_at_settle[k] != null)
                    .map((k) => `${k}=${m.metrics_at_settle[k]}`)
                    .join(" ") || JSON.stringify(m.metrics_at_settle)
                  : at.notSettled}
              </td>
              <td className="text-right">
                <MemberRowActions m={m} />
              </td>
            </tr>
          ))}
          {members.length === 0 && (
            <tr>
              <td colSpan={7} className="py-2">
                <EmptyState title={at.membersEmpty} compact />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
