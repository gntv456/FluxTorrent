import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { api, ApiError } from "@/lib/api-client";
import { LocaleProvider } from "@/i18n/client";
import { fmt, type Locale } from "@/i18n/config";
import { deepMergeDict } from "@/i18n/merge";
import { zhCN } from "@/i18n/zh-CN";
import { en } from "@/i18n/en";
import { zhTW } from "@/i18n/zh-TW";
import { ja } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";
import ClassesPage from "@/app/(main)/classes/page";
import {
  DIMS,
  dimLabel,
  fmtBytes,
  fmtGap,
  fmtNum,
  fmtOptBytes,
  fmtOptRatio,
  fmtVal,
  type ClassRow,
  type ClassesData,
  type ClassesDict,
  type Dim,
} from "@/app/(main)/classes/_parts/classes-format";

/** /classes 多语言化（2026-12-12）：此前整页硬编码简体。三块：
 *  ① 四语字典对齐（键齐全、占位符一致、维度名互不相同）
 *  ② 格式化算式——锁定从页面拆出前的行为（改写不该改数）
 *  ③ 四语整页渲染——无占位符泄漏、表头/进度条有名、错误态本地化 */

// setup（vitest.setup.ts）把 useI18n 全局钉成 zh-CN；本文件要四语各渲一遍，
// 就地覆盖成「读当前语言的字典」。只影响本文件，不动全局装配。
const h = vi.hoisted(() => ({ dict: null as unknown, locale: "zh-CN" }));

vi.mock("@/i18n/client", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/i18n/client")>();
  const { zhCN } = await import("@/i18n/zh-CN");
  return {
    ...orig,
    useI18n: () => ({
      dict: (h.dict as Dict | null) ?? zhCN,
      locale: h.locale as Locale,
      currency: "魔力",
    }),
  };
});

const GB = 1024 ** 3;
const loc = (n: number) => n.toLocaleString();

const DICTS: [Locale, Dict][] = [
  ["zh-CN", zhCN],
  ["en", en],
  ["zh-TW", zhTW],
  ["ja", deepMergeDict(zhCN, ja)],
];

const placeholders = (s: string) =>
  [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("classes 字典四语对齐", () => {
  const src = zhCN.classes as Record<string, string>;

  it("源字典每个键都是非空文案", () => {
    expect(Object.keys(src).length).toBeGreaterThan(0);
    for (const [k, v] of Object.entries(src)) {
      expect(v, k).toEqual(expect.stringMatching(/\S/));
    }
  });

  it.each(DICTS)("%s：键集与占位符同源字典一致", (_l, d) => {
    const c = d.classes as Record<string, string>;
    expect(Object.keys(c).sort()).toEqual(Object.keys(src).sort());
    for (const k of Object.keys(src)) {
      expect(placeholders(c[k]), k).toEqual(placeholders(src[k]));
    }
  });

  it.each(DICTS)("%s：八维显示名互不相同", (_l, d) => {
    const labels = dimLabel(d.classes);
    expect(Object.keys(labels).sort()).toEqual([...DIMS].sort());
    expect(new Set(DIMS.map((k) => labels[k])).size).toBe(DIMS.length);
  });

  it("en 段不夹中文", () => {
    for (const [k, v] of Object.entries(en.classes)) {
      expect(v, k).not.toMatch(/[\u4e00-\u9fff]/);
    }
  });

  it("判据自检：少一个占位符能被查出", () => {
    expect(placeholders("あと {n} {unit}")).toEqual(["n", "unit"]);
    expect(placeholders("あと {n}"))
      .not.toEqual(placeholders("{n} {unit} to go"));
  });
});

describe("格式化算式（与拆出前逐字一致）", () => {
  const c = zhCN.classes;

  it("fmtBytes：非正数是破折号，GB/TB 换档", () => {
    expect(fmtBytes(0)).toBe("—");
    expect(fmtBytes(-5)).toBe("—");
    expect(fmtBytes(GB)).toBe("1.0 GB");
    expect(fmtBytes(100 * GB)).toBe("100 GB");
    expect(fmtBytes(1024 * GB)).toBe("1 TB");
  });

  it("fmtNum / fmtOptBytes / fmtOptRatio：空值与换算", () => {
    expect(fmtNum(0)).toBe("—");
    expect(fmtNum(1234567)).toBe(loc(1234567));
    expect(fmtOptBytes(null)).toBe("—");
    expect(fmtOptBytes(GB)).toBe("1.0 GB");
    expect(fmtOptRatio(null)).toBe("—");
    expect(fmtOptRatio(0)).toBe("—");
    expect(fmtOptRatio(10000)).toBe("1.00");
    expect(fmtOptRatio(12500)).toBe("1.25");
  });

  it("fmtVal：各维取各自的格式", () => {
    expect(fmtVal(c, "uploaded", 60 * GB)).toBe("60.0 GB");
    expect(fmtVal(c, "ratio_bp", Number.MAX_SAFE_INTEGER)).toBe("∞");
    expect(fmtVal(c, "ratio_bp", 15000)).toBe("1.50");
    expect(fmtVal(c, "seed_count", 1200)).toBe(loc(1200));
    expect(fmtVal(c, "download_count", 12)).toBe("12");
    expect(fmtVal(c, "seed_hours", 0)).toBe("—");
    expect(fmtVal(c, "seed_hours", 1234)).toBe(`${loc(1234)} h`);
    expect(fmtVal(c, "account_age_days", 0)).toBe("—");
    expect(fmtVal(c, "account_age_days", 30)).toBe("30 天");
  });

  it("fmtGap：四类差值（简体）", () => {
    expect(fmtGap(c, "uploaded", 90 * GB)).toBe("还差 90.0 GB");
    expect(fmtGap(c, "uploaded", 150 * GB)).toBe("还差 150 GB");
    expect(fmtGap(c, "downloaded", 2048 * GB)).toBe("还差 2.0 TB");
    expect(fmtGap(c, "seed_hours", 1234)).toBe(`还差 ${loc(1234)} h`);
    expect(fmtGap(c, "account_age_days", 64)).toBe("还差 64 天（约 3 个月）");
    expect(fmtGap(c, "download_count", 18)).toBe("还差 18 个");
  });

  it("fmtGap：英文按自己的语序，数字不受语言影响", () => {
    const e = en.classes;
    expect(fmtGap(e, "uploaded", 90 * GB)).toBe("90.0 GB to go");
    expect(fmtGap(e, "seed_hours", 150)).toBe("150 h to go");
    expect(fmtGap(e, "account_age_days", 64))
      .toBe("64 days to go (~3 months)");
    expect(fmtGap(e, "seed_count", 11)).toBe("11 to go");
  });
});

/** 两档阶梯 + 一档授予档；me 在 LV1，下一级 LV2 八维全启用 */
function fixture(meClass = 1): ClassesData {
  const rule = (id: number, name: string, k: number): ClassRow => ({
    id,
    name,
    has_rule: true,
    min_uploaded: 50 * k * GB,
    min_download_count: 10 * k,
    min_seed_hours: 100 * k,
    min_account_age_days: 28 * k,
    demotable: id !== 0,
    min_downloaded: 20 * k * GB,
    min_seed_volume: 30 * k * GB,
    min_seed_count: 5 * k,
    min_ratio_bp: 10000 + 2500 * k,
  });
  return {
    me_class: meClass,
    me_stats: {
      uploaded: 60 * GB,
      download_count: 12,
      seed_hours: 150,
      account_age_days: 20,
      downloaded: 5 * GB,
      seed_volume: 45 * GB,
      seed_count: 4,
      // 后端「无下载量」哨兵 ⇒ 前端按无穷大
      ratio_bp: 2147483647,
    },
    classes: [
      rule(0, "User", 1),
      rule(1, "Power User", 2),
      rule(2, "Elite User", 3),
      { ...rule(9, "VIP", 0), has_rule: false },
    ],
    staff_classes: [{ id: 20, name: "Moderator" }],
  };
}

function renderPage(locale: Locale, dict: Dict) {
  h.dict = dict;
  h.locale = locale;
  return render(
    <LocaleProvider dict={dict} locale={locale}>
      <ClassesPage />
    </LocaleProvider>,
  );
}

/** 某一维进度卡的首行（维度名 + 差值/达标） */
function headOf(c: ClassesDict, k: Dim): string {
  const head = screen.getByText(dimLabel(c)[k], { selector: "span" });
  return head.parentElement?.textContent ?? "";
}

describe.each(DICTS)("/classes 整页渲染（%s）", (locale, dict) => {
  const c = dict.classes;
  const labels = dimLabel(c);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("阶梯表：10 列表头都带 scope，当前档有标记，降级列走字典", async () => {
    vi.spyOn(api, "get").mockResolvedValue(fixture());
    const { container } = renderPage(locale, dict);
    await screen.findByRole("heading", { name: c.title });
    const heads = within(screen.getByRole("table"))
      .getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent)).toEqual([
      c.colClass,
      ...DIMS.map((k) => labels[k]),
      c.colDemote,
    ]);
    for (const h of heads) expect(h).toHaveAttribute("scope", "col");
    expect(screen.getByText(c.current)).toBeInTheDocument();
    // LV1/LV2 两档 demotable，LV0 不降；授予档不进阶梯
    expect(screen.getAllByText(c.demotable)).toHaveLength(2);
    expect(container.textContent).not.toMatch(/\{\w+\}/);
  });

  it("进度卡：八维各一格，达标/差值与算式一致，未全达标出提示", async () => {
    vi.spyOn(api, "get").mockResolvedValue(fixture());
    renderPage(locale, dict);
    await screen.findByRole("heading", { name: c.title });
    expect(headOf(c, "uploaded"))
      .toBe(labels.uploaded + fmtGap(c, "uploaded", 90 * GB));
    expect(headOf(c, "account_age_days"))
      .toBe(labels.account_age_days + fmtGap(c, "account_age_days", 64));
    expect(headOf(c, "ratio_bp")).toBe(labels.ratio_bp + c.met);
    const bars = screen.getAllByRole("progressbar");
    expect(bars).toHaveLength(DIMS.length);
    expect(bars.map((b) => b.getAttribute("aria-label")))
      .toEqual(DIMS.map((k) => labels[k]));
    expect(screen.getByText(c.notAllMetNote)).toBeInTheDocument();
    expect(screen.queryByText(c.allMetNote)).not.toBeInTheDocument();
  });

  it("授予档与职务等级各一句，名单填进占位符", async () => {
    vi.spyOn(api, "get").mockResolvedValue(fixture());
    renderPage(locale, dict);
    await screen.findByRole("heading", { name: c.title });
    // 逐字比对：占位符 {names} 已被名单替换、前后文案原样
    expect(screen.getByText(fmt(c.grantedLine, { names: "VIP" })))
      .toBeInTheDocument();
    expect(screen.getByText(fmt(c.staffLine, { names: "Moderator" })))
      .toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\{names\}/);
  });

  it("已是最高等级：出满级文案而非进度卡", async () => {
    vi.spyOn(api, "get").mockResolvedValue(fixture(2));
    renderPage(locale, dict);
    const line = fmt(c.maxLevel, { name: "Elite User" });
    expect(await screen.findByText(line)).toBeInTheDocument();
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
  });

  it("取数失败：按错误码出本地化标签，不露原始异常", async () => {
    vi.spyOn(api, "get")
      .mockRejectedValue(new ApiError(2001, "unauthorized", undefined, 401));
    renderPage(locale, dict);
    expect(await screen.findByText(dict.errors[2001]))
      .toBeInTheDocument();
    expect(document.body.textContent).not.toContain("unauthorized");
    expect(document.body.textContent).not.toContain("ApiError");
  });
});
