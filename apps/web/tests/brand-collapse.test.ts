import { describe, expect, it } from "vitest";
import { brandFits } from "@/lib/brand-collapse";

// 数值取自 2026-12-19 实测（1440×900，brand 主题，站名 11 字）：
//   100%：行 1440，站名 Link 整词 178，菜单槽 505
//   200%：行 1440，站名 Link 整词 347，菜单槽保底 448
describe("brandFits：站名整词显示 ⇔ 行宽 − 其它固定物 − 菜单保底 ≥ 站名整词宽", () => {
  it("宽裕时整词显示", () => {
    expect(brandFits(1440, 1440 - 178 - 505, 505, 178)).toBe(true);
  });

  it("站名 + 菜单保底放不下时收成站标", () => {
    // 1024@200%：其它固定物约 279+内边距，站名 347，保底 448 → 279+448+347=1074 > 1024
    expect(brandFits(1024, 279, 448, 347)).toBe(false);
  });

  it("刚好相等算放得下（不抖）", () => {
    expect(brandFits(1074, 279, 448, 347)).toBe(true);
    expect(brandFits(1073.5, 279, 448, 347)).toBe(false);
  });

  it("任一量不是有限数时保守地整词显示（量不到不乱收）", () => {
    expect(brandFits(NaN, 279, 448, 347)).toBe(true);
    expect(brandFits(1024, NaN, 448, 347)).toBe(true);
    expect(brandFits(1024, 279, Infinity, 347)).toBe(true);
  });

  it("窄屏没有菜单槽（menuMin=0）：只与其它固定物比", () => {
    expect(brandFits(390, 200, 0, 178)).toBe(true);
    expect(brandFits(390, 220, 0, 178)).toBe(false);
  });
});
