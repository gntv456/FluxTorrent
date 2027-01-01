import { describe, expect, it } from "vitest";
import { glassEnabled, glassStyle, glassValues } from "@/lib/site-glass";

/** 板块磨砂玻璃（0448）：值会直接进 CSS calc()，越界与非数必须夹紧 */
describe("site-glass", () => {
  it("缺省与非法值回落默认档（88% / 12px / 下限 94%）", () => {
    expect(glassValues(null)).toEqual({ alpha: 88, blur: 12, floor: 94 });
    expect(glassValues({})).toEqual({ alpha: 88, blur: 12, floor: 94 });
    expect(glassValues({ alpha: NaN, blur: undefined })).toEqual({
      alpha: 88,
      blur: 12,
      floor: 94,
    });
  });

  it("越界夹紧：alpha 0~100、blur 0~30、floor 0~100", () => {
    expect(glassValues({ alpha: 250, blur: 999, floor: 250 })).toEqual({
      alpha: 100,
      blur: 30,
      floor: 100,
    });
    expect(glassValues({ alpha: -20, blur: -1, floor: -5 })).toEqual({
      alpha: 0,
      blur: 0,
      floor: 0,
    });
  });

  it("alpha=100 视为关闭；0 仍是启用（全透明但挂磨砂）", () => {
    expect(glassEnabled({ alpha: 100 })).toBe(false);
    expect(glassStyle({ alpha: 100, blur: 20 })).toBeNull();
    expect(glassEnabled({ alpha: 0 })).toBe(true);
  });

  it("启用时写成 --glass-alpha / --glass-blur；floor 默认 94 不写覆盖", () => {
    expect(glassStyle({ alpha: 70, blur: 18 })).toEqual({
      "--glass-alpha": "0.7",
      "--glass-blur": "18px",
    });
  });

  it("floor 非默认时写 --glass-floor 覆盖主题下限（0585）", () => {
    expect(glassStyle({ alpha: 80, blur: 12, floor: 80 })).toEqual({
      "--glass-alpha": "0.8",
      "--glass-blur": "12px",
      "--glass-floor": "0.8",
    });
    expect(glassStyle({ alpha: 80, floor: 100 })).toEqual({
      "--glass-alpha": "0.8",
      "--glass-blur": "12px",
      "--glass-floor": "1",
    });
  });
});
