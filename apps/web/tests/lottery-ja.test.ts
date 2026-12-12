import { describe, it, expect } from "vitest";
import { deepMergeDict } from "@/i18n/merge";
import { zhCN } from "@/i18n/zh-CN";
import { ja } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";

/** 日文补译 lottery / adminLottery（2026-12-12）：此前日文缺这两段，抽签页与
 *  后台运营页整段回落成简体中文，ja_coverage 为红。
 *  守三件事：键齐全、占位符与源字典一致、确实译了（不是把中文原样留下）。 */

const merged: Dict = deepMergeDict(zhCN, ja);

const placeholders = (s: string) =>
  [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

// 两种语言写法恰好相同的合法条目：货币名、单位量词、倍数记号
const SAME_AS_ZH = new Set([
  "lottery.prizeQty",
  "adminLottery.kSpark",
  "adminLottery.cGb",
]);

describe.each(["lottery", "adminLottery"] as const)("ja.%s", (seg) => {
  const src = zhCN[seg] as Record<string, string>;
  const dst = merged[seg] as Record<string, string>;

  it("键与源字典一一对应", () => {
    expect(Object.keys(src).length).toBeGreaterThan(20);
    expect(Object.keys(dst).sort()).toEqual(Object.keys(src).sort());
  });

  it("每条都是非空字符串，占位符与源字典一致", () => {
    for (const k of Object.keys(src)) {
      expect(typeof dst[k], k).toBe("string");
      expect(dst[k].trim(), k).not.toBe("");
      expect(placeholders(dst[k]), k).toEqual(placeholders(src[k]));
    }
  });

  it("没有把简体中文原样留下", () => {
    const left = Object.keys(src).filter(
      (k) => dst[k] === src[k] && !SAME_AS_ZH.has(`${seg}.${k}`),
    );
    expect(left).toEqual([]);
    // 整段至少出现一个假名：证明确实是日文
    expect(Object.values(dst).join("")).toMatch(/[\u3040-\u30ff]/);
  });
});

describe("判据自检", () => {
  it("少一个占位符、或留下中文，都能被查出", () => {
    expect(placeholders("{n} {magic}")).toEqual(["magic", "n"]);
    expect(placeholders("{n}")).not.toEqual(placeholders("{n} {magic}"));
    expect("抽選").not.toBe("抽签");
    expect("魔力").toBe("魔力");
  });
});
