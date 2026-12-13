import { describe, it, expect } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";
import { en } from "@/i18n/en";
import { ja } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";
import {
  auditLabelsZh,
  auditLabelsTw,
  auditLabelsEn,
  auditLabelsJa,
} from "@/i18n/audit-labels";
import {
  termsPanelZh,
  termsPanelTw,
  termsPanelEn,
  termsPanelJa,
} from "@/i18n/terms-panel";

/** 字典键级覆盖（2026-12-12）。
 *
 *  scripts/ja_coverage.mjs 只比**顶层段名**：段在、段内的键缺，它看不见——
 *  日文因此缺了 800 个键（整段回落简体）却一直报「100%」。本文件改比**键**：
 *  任何语言相对简体少一个键，这里就红。
 *
 *  日文是 DeepPartial（段级回落是设计）。2026-12-13 起日文已**零缺键**，
 *  所以不再有「已知缺口」清单——缺任何一个键都红。 */

/** 展平成「路径 → 值」。数组叶子（如分段词表）当作一个值。
 *  ⚠ 键名本身可以带点（auditLabels 的 "2fa.admin_clear"、"adapter:delete"），
 *  所以路径分隔符用 \u0000——任何字典键里都不会出现的字符。用 "." 拼再按
 *  "." 拆，会把这种键误判成缺键（首版就把英文多报了 319 个）。 */
const SEP = "\u0000";
function leaves(obj: unknown, prefix = "", out = new Map<string, unknown>()) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}${SEP}${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) leaves(v, p, out);
    else out.set(p, v);
  }
  return out;
}
const at = (obj: unknown, path: string): unknown => {
  let cur = obj;
  for (const k of path.split(SEP)) {
    if (cur === null || typeof cur !== "object" || !(k in cur)) {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
};
/** 顶层段名（路径的第一段） */
const topSeg = (path: string) => path.split(SEP)[0];
const placeholders = (s: string) =>
  [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const ZH = leaves(zhCN);
/** 失败信息里路径显示成点号（内部用 \u0000 分隔，不可见） */
const show = (paths: string[]) => paths.map((p) => p.split(SEP).join("."));

/** 日文已知的缺键段。**2026-12-13 起为空：日文零缺键。**
 *  只许保持为空。要新增一个段名，先说明为什么这段可以暂时显示简体中文。 */
const JA_KNOWN_GAPS: string[] = [];

describe("字典键级覆盖", () => {
  it("zh-CN 有可观的文案量（防空字典假绿）", () => {
    expect(ZH.size).toBeGreaterThan(8000);
  });

  it("判据自检：少一个键、丢一个占位符都能被查出", () => {
    const base = { a: { x: "{n} 个", y: "b" } };
    const partial = { a: { x: "{n} 个" } };
    const baseKeys = [...leaves(base).keys()];
    const missing = baseKeys.filter((k) => !leaves(partial).has(k));
    expect(missing.map((k) => k.split(SEP).join("."))).toEqual(["a.y"]);
    expect(placeholders("{n} 个")).not.toEqual(placeholders("个"));
  });

  it("日文：零缺键（棘轮已收到底，缺任何一个键都红）", () => {
    const missing = [...ZH.keys()].filter((k) => at(ja, k) === undefined);
    expect(
      show(missing),
      "日文缺键（请补译）",
    ).toEqual([]);
    // 清单必须保持为空（棘轮只收紧）
    expect(JA_KNOWN_GAPS, "日文已零缺键，JA_KNOWN_GAPS 必须为空").toEqual([]);
  });

  it("日文：已补译的段不许再退化（棘轮只收紧）", () => {
    // 2026-12-12/13 补全的段；以后补译一段就加进来
    const fullyTranslated = [
      "uxOpt",
      "games",
      "lottery",
      "adminLottery",
      "classes",
      "security2fa",
      "nav",
      "common",
      "torrent",
      "works",
      "adminNav",
      "auditLabels",
      "termsPanel",
      "adminClasses",
    ];
    for (const seg of fullyTranslated) {
      const keys = [...ZH.keys()].filter((k) => topSeg(k) === seg);
      expect(keys.length, seg).toBeGreaterThan(0);
      const missing = keys.filter((k) => at(ja, k) === undefined);
      expect(show(missing), `${seg} 段出现缺键`).toEqual([]);
    }
  });

  it("日文：已译键的占位符与简体一致", () => {
    const bad: string[] = [];
    for (const [path, v] of ZH) {
      if (typeof v !== "string") continue;
      const jv = at(ja, path);
      if (typeof jv !== "string") continue;
      if (placeholders(jv).join() !== placeholders(v).join()) bad.push(path);
    }
    expect(show(bad), "日文占位符与简体不一致").toEqual([]);
  });

  // 日文的「译名统一」「简体字混入」两条质量守卫在 ja-quality.test.ts（本文件贴
  // 300 行门禁顶，拆出去的）。

  it("auditLabels / termsPanel：四语键集与简体逐键相同", () => {
    // ⚠ 为什么要在运行时再核一遍：auditLabelsZh 自带 `as Record<string, string>`，
    // 于是 `typeof auditLabelsZh` 退化成 Record<string, string>——后面的 Tw/En/Ja
    // 标注它等于什么都没约束。实测（2026-12-13 负控）：把日文的一个键改错名、
    // 或整条删掉，tsc 都是 0 报错。这两段各自成文件、不经过 Dict，上面的
    // leaves() 对比也只看得到 zhCN（它引用的是同一个对象）。所以在这里按
    // 运行时对象逐键比。termsPanel 没有 `as`，tsc 本来就能守住，一并核无妨。
    type Bag = Record<string, string>;
    const audit = auditLabelsZh as Bag;
    const pairs: [string, Bag, Bag][] = [
      ["auditLabels.tw", audit, auditLabelsTw as Bag],
      ["auditLabels.en", audit, auditLabelsEn as Bag],
      ["auditLabels.ja", audit, auditLabelsJa as Bag],
      ["termsPanel.tw", termsPanelZh, termsPanelTw],
      ["termsPanel.en", termsPanelZh, termsPanelEn],
      ["termsPanel.ja", termsPanelZh, termsPanelJa],
    ];
    const zhKeys = Object.keys(auditLabelsZh);
    expect(zhKeys.length, "简体 auditLabels 不应空").toBeGreaterThan(300);
    for (const [name, base, other] of pairs) {
      const missing = Object.keys(base).filter((k) => !(k in other));
      const extra = Object.keys(other).filter((k) => !(k in base));
      expect(show(missing), `${name} 缺键`).toEqual([]);
      expect(show(extra), `${name} 多出简体没有的键`).toEqual([]);
      for (const [k, v] of Object.entries(other)) {
        expect(typeof v, `${name}.${k} 的值应是字符串`).toBe("string");
        const len = (v as string).trim().length;
        expect(len, `${name}.${k} 不应是空串`).toBeGreaterThan(0);
      }
    }
  });

  it("英文、繁体：零缺键，且占位符一致", () => {
    // 已知缺键：**2026-12-13 起为空**。此前英/繁各缺 16 条魔力流水的类型标签
    // （my.kinds.*，消费点 my-spark/_parts/ledger-panel.tsx 直接渲染、不经 fmt），
    // 用户在这些流水上看到的是「Other」。只许保持为空。
    const KNOWN: Record<string, string[]> = { en: [], "zh-TW": [] };
    // 占位符不一致的已知清单：**2026-12-13 起为空**。此前登记过的 5 条都已处置：
    //   games.mole.bombNote（en）        代码 .replace("{n}") 而英文写死 Two ⇒ 改回 {n}
    //   torrentManage2.delDouble（en）   代码 replaceAll("{magic}") 而英文没占位符 ⇒ 补上
    //   shop.ledgerNote（en）            对齐简体，两个 {magic}
    //   adminForums.catDelNonEmpty       译文带 {name}/{n} 更完整 ⇒ 简体对齐译文
    //   common.notFoundHintGames         {玩法}/{game} 是直接渲染的字面量 ⇒ 四语改成
    //                                    不带花括号的「/games/游戏名」写法
    // 以后占位符与简体不一致一律视为缺陷，不再登记。
    const PH_KNOWN: Record<string, string[]> = { en: [], "zh-TW": [] };
    for (const [name, dict] of [
      ["en", en],
      ["zh-TW", zhTW],
    ] as const) {
      const missing: string[] = [];
      const badPh: string[] = [];
      for (const [path, v] of ZH) {
        const other = at(dict as Dict, path);
        if (other === undefined) {
          missing.push(path);
          continue;
        }
        if (typeof v === "string" && typeof other === "string") {
          if (placeholders(other).join() !== placeholders(v).join()) {
            badPh.push(path);
          }
        }
      }
      const known = KNOWN[name] ?? [];
      // 新增的缺键
      const fresh = missing.filter((p) => !known.includes(p));
      expect(show(fresh), `${name} 新增缺键`).toEqual([]);
      // 清单里已经补掉的条目要删掉（棘轮只收紧）
      const stale = known.filter((p) => !missing.includes(p));
      expect(show(stale), `${name} 已补译，请从 KNOWN 清单删除`).toEqual([]);
      // 占位符不一致：已登记的既有问题（见 PH_KNOWN），不许新增
      const phKnown = PH_KNOWN[name] ?? [];
      const phFresh = badPh.filter((p) => !phKnown.includes(p));
      expect(show(phFresh), `${name} 新增占位符不一致`).toEqual([]);
      const phStale = phKnown.filter((p) => !badPh.includes(p));
      expect(show(phStale), `${name} 占位符已修好，请从 PH_KNOWN 删除`).toEqual([]);
    }
  });

  it("adminNav：库种子里的后台工具都有四语条目（缺则英/繁/日显示中文）", () => {
    // staff_panel_entries（panel='admin'）的 tab_key 全集，2026-12-13 取自本地库
    // （39 条；各迁移 `INSERT INTO staff_panel_entries` 种入）。新增后台工具时
    // 把 tab_key 加进来——否则该入口和页头在非简体界面回落成库里的中文。
    const seeded = [
      "adduser", "applications", "arcade", "attendance", "autoreview",
      "cats", "classes", "content", "donateorders", "emaildomains",
      "embedrules", "exams", "faq", "flxlottery", "freeleech", "fundings",
      "gacha", "incrementbulk", "jixiao", "medals", "menu", "notconnect",
      "p2tools", "pages", "polls", "props", "regquiz", "resetpass", "roles",
      "rules", "sections", "staffmess", "subawards", "tagdict", "tasks",
      "terms", "userfields", "warned", "wiki",
    ];
    const navOf = (d: unknown) =>
      (d as { adminNav?: Record<string, unknown> }).adminNav ?? {};
    for (const [name, dict] of [
      ["zh-CN", zhCN],
      ["en", en],
      ["zh-TW", zhTW],
      ["ja", ja],
    ] as const) {
      const nav = navOf(dict);
      const missing = seeded.filter((k) => !(k in nav));
      expect(missing, `${name} adminNav 缺条目`).toEqual([]);
      // 条目得是外壳认得的形状：{ label, tip } 都是非空字符串
      const broken = seeded.filter((k) => {
        const e = nav[k] as { label?: unknown; tip?: unknown } | undefined;
        return (
          !e ||
          typeof e.label !== "string" ||
          !e.label.trim() ||
          typeof e.tip !== "string" ||
          !e.tip.trim()
        );
      });
      expect(broken, `${name} adminNav 条目形状不对`).toEqual([]);
    }
  });
});
