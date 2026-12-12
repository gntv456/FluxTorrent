import { describe, it, expect } from "vitest";
import { deepMergeDict } from "@/i18n/merge";
import { zhCN } from "@/i18n/zh-CN";
import { ja } from "@/i18n/ja";
import type { DeepPartial } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";

/** 段级回落语言（E10）的深合并语义：翻到的覆盖、缺的回落、类型完整。 */

// 回落语义用**合成**的「只翻了一部分」字典来验，不依赖真实日文恰好缺哪一段。
// 2026-12-12：日文已全量翻译，原先拿 nav.bank / forums 当「未翻」例子的两例
// 前提过期（合并逻辑本身没坏）。
const partial: DeepPartial<Dict> = {
  nav: { home: "ホーム" },
};

describe("deepMergeDict（ja 段级回落）", () => {
  const merged: Dict = deepMergeDict(zhCN, ja);

  it("翻到的段生效（nav.home 为日语）", () => {
    expect(merged.nav.home).toBe("ホーム");
  });

  it("翻到的键生效，同段未翻的键回落 zh-CN", () => {
    const m = deepMergeDict(zhCN, partial);
    expect(m.nav.home).toBe("ホーム");
    // 合成字典的 nav 只翻了 home：bank/donate 应保持中文
    expect(m.nav.bank).toBe(zhCN.nav.bank);
    expect(m.nav.donate).toBe(zhCN.nav.donate);
  });

  it("没碰的整段原样回落 zh-CN", () => {
    const m = deepMergeDict(zhCN, partial);
    expect(m.forums).toEqual(zhCN.forums);
    expect(m.gomoku).toEqual(zhCN.gomoku);
  });

  it("真实日文字典的键确实生效（抽签段不再回落中文）", () => {
    expect(merged.lottery.title).toBe("固定抽選");
    expect(merged.adminLottery.title).toBe("固定抽選の運営");
  });

  it("段级部分覆盖不丢同段兄弟键", () => {
    // common 段被部分覆盖，但 zh-CN.common 的全部键仍在
    for (const k of Object.keys(zhCN.common)) {
      expect(merged.common).toHaveProperty(k);
    }
  });

  it("合并结果是完整的 Dict（每个顶层段都在）", () => {
    for (const k of Object.keys(zhCN)) {
      expect(merged).toHaveProperty(k);
    }
  });

  it("占位符在译文中保留（nav.spark 的 {magic}）", () => {
    expect(merged.nav.spark).toContain("{magic}");
  });
});
