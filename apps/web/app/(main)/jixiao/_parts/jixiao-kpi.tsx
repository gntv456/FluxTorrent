"use client";

/** 年史汇总 KPI 格（绩效完善批拆件，守 _inner 行数门）。
 *  复用 exams _inner 的 pgstats k/v 格语义（.k=标签在上、.v=数值在下）；
 *  数据源 GET /jixiao/my 的聚合块（total_12m：近12个月实发合计；
 *  qualified_total：累计达标月数，与加成档位同口径）。 */
export function JixiaoKpi({
  total12m,
  qualifiedTotal,
  kpiTotalLabel,
  kpiQualifiedLabel,
  currency,
}: {
  total12m: number;
  qualifiedTotal: number;
  kpiTotalLabel: string;
  kpiQualifiedLabel: string;
  currency: string;
}) {
  return (
    <div className="pgstats">
      <div>
        <div className="k">{kpiTotalLabel}</div>
        <div className="v">
          {total12m.toLocaleString()}
          <small>{currency}</small>
        </div>
      </div>
      <div>
        <div className="k">{kpiQualifiedLabel}</div>
        <div className="v">{qualifiedTotal.toLocaleString()}</div>
      </div>
    </div>
  );
}
