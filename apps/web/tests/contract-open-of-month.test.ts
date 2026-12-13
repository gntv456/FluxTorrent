import { describe, it, expect } from "vitest";
import { openOfThisMonth } from "@/app/(main)/contracts/_parts/open-of-month";

/** 契约页「当月已签」的判定（2026-12-13）。
 *
 *  首版只看 status==='open'：契约次月初才结算，结算晚于月初时上月的行
 *  仍是 open ⇒ 整类档位被锁死、当月想签也签不了。这里钉住「按月筛」。 */

const row = (
  kind: string,
  month: string,
  status = "open",
  extra: Record<string, unknown> = {},
) => ({ id: 1, kind, month, status, target: 1, ...extra });

// 固定「现在」：UTC 2027-01-03（月初第 3 天，上月通常还没结算）
const jan3 = new Date(Date.UTC(2027, 0, 3, 12, 0, 0));

describe("openOfThisMonth", () => {
  it("上月的行仍是 open 时不算当月已签（首版 bug）", () => {
    const out = openOfThisMonth([row("seed", "2026-12-01")], jan3);
    expect(out).toEqual([]);
  });

  it("当月的 open 行算已签", () => {
    const out = openOfThisMonth([row("seed", "2027-01-01")], jan3);
    expect(out.map((r) => r.kind)).toEqual(["seed"]);
  });

  it("上月未结算 + 当月已签：只留当月那条", () => {
    const rows = [
      row("seed", "2027-01-01", "open", { target: 2 }),
      row("seed", "2026-12-01", "open", { target: 1 }),
    ];
    const out = openOfThisMonth(rows, jan3);
    expect(out.map((r) => r.target)).toEqual([2]);
  });

  it("当月但已结算的不算（状态不是 open）", () => {
    const settled = row("seed", "2027-01-01", "settled");
    const breached = row("seed", "2027-01-01", "breached");
    const out = openOfThisMonth([settled, breached], jan3);
    expect(out).toEqual([]);
  });

  it("做种与发布各算各的", () => {
    const rows = [row("seed", "2027-01-01"), row("publish", "2027-01-01")];
    expect(openOfThisMonth(rows, jan3).map((r) => r.kind)).toEqual([
      "seed",
      "publish",
    ]);
  });

  it("月份按 UTC 算，与签约口同口径（月初前 8 小时仍属上月）", () => {
    // UTC 还是 12-31 16:00（北京时间已是 1-1 00:00）：签约口此时仍把新签
    // 落在 12 月，页面必须一致，否则显示「可签」而实际签进了上月那行
    const dec31 = new Date(Date.UTC(2026, 11, 31, 16, 0, 0));
    expect(openOfThisMonth([row("seed", "2026-12-01")], dec31)).toHaveLength(1);
    expect(openOfThisMonth([row("seed", "2027-01-01")], dec31)).toEqual([]);
  });

  it("month 带时间部分也认（只比日期）", () => {
    const out = openOfThisMonth([row("seed", "2027-01-01T00:00:00Z")], jan3);
    expect(out).toHaveLength(1);
  });

  it("null / 空数组都回空数组", () => {
    expect(openOfThisMonth(null, jan3)).toEqual([]);
    expect(openOfThisMonth([], jan3)).toEqual([]);
  });

  it("跨年：1 月的「当月」不是去年的 1 月", () => {
    const out = openOfThisMonth([row("seed", "2026-01-01")], jan3);
    expect(out).toEqual([]);
  });
});
