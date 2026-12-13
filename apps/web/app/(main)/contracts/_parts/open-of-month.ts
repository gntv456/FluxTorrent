/** 「我的契约」里**当月**进行中的那几份（做种、发布各至多一份）。
 *
 *  必须按月筛，不能只看 status：契约在次月初结算，结算晚于月初时上月
 *  的行仍是 open——只看 status 会把整类档位锁死，当月想签也签不了
 *  （2026-12-13 实测发现）。月份口径同签约口 current_month（UTC 月首日，
 *  gaps_http/contract.rs）；接口的 month 是 YYYY-MM-DD。
 *
 *  now 由调用方传入，测试用固定日期、不依赖真实时钟。 */
type Row = { kind: string; month: string; status: string };

export function openOfThisMonth<T extends Row>(
  rows: T[] | null | undefined,
  now: Date,
): T[] {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const thisMonth = `${y}-${m}-01`;
  return (rows ?? []).filter(
    (r) => r.status === "open" && r.month.slice(0, 10) === thisMonth,
  );
}
