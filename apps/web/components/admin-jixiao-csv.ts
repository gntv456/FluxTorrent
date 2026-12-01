"use client";

/** 发薪记录 CSV 导出（绩效完善批拆件）。
 *  复用 gacha-records-export 的 Blob 下载模式；BOM 头防 Excel 打开乱码。
 *  字段与 GET /admin/jixiao/payroll 的 list 行一致，不做二次加工。
 *  paid_by 保留原始枚举（worker/self），便于表外再处理。 */
import type { Payroll } from "@/components/admin-jixiao-payroll";

const HEAD = "period,username,type,amount,bonus,paid_by,settled_at";

function csvOf(pay: Payroll): string {
  const body = pay.list
    .map((r) =>
      [
        pay.period,
        r.username,
        r.type_name,
        r.amount,
        r.bonus,
        r.paid_by,
        r.settled_at,
      ]
        // 值内逗号/引号转义（姓名/岗位名可能带逗号）
        .map((v) => {
          const s = String(v);
          return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
        })
        .join(","),
    )
    .join("\n");
  return `${HEAD}\n${body}`;
}

export function downloadPayrollCsv(pay: Payroll): void {
  // \uFEFF = UTF-8 BOM，Excel 直开不乱码
  const blob = new Blob(["\uFEFF" + csvOf(pay)], {
    type: "text/csv;charset=utf-8",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `jixiao-payroll-${pay.period}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
