import { describe, it, expect } from "vitest";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";
import { en } from "@/i18n/en";
import { ja } from "@/i18n/ja";
import type { Dict } from "@/i18n/zh-CN";

/** 字典键级覆盖（2026-12-12）。
 *
 *  scripts/ja_coverage.mjs 只比**顶层段名**：段在、段内的键缺，它看不见——
 *  日文因此缺了 800 个键（整段回落简体）却一直报「100%」。本文件改比**键**：
 *  任何语言相对简体少一个键，这里就红。
 *
 *  日文是 DeepPartial（段级回落是设计），所以对它只设「不许比现在更差」的
 *  棘轮；英文、繁体声明为完整 Dict，少键本来就过不了 tsc，这里再守占位符。 */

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

/** 日文已知的缺键段（2026-12-13 按精确键名实测，共 414 条，全是后台性质）。
 *  只许减不许增：补译一段就把它从这里删掉；要新增一个段名，先说明为什么
 *  这段可以暂时显示简体中文。
 *  - auditLabels 385（审计日志 action → 人话，仅管理员可见）
 *  - termsPanel 20（术语面板）
 *  - adminClasses 9（等级规则表的表头） */
const JA_KNOWN_GAPS = ["adminClasses", "auditLabels", "termsPanel"];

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

  it("日文：没有已知缺口之外的新缺键", () => {
    const missing = [...ZH.keys()].filter((k) => at(ja, k) === undefined);
    const unexpected = missing.filter(
      (k) => !JA_KNOWN_GAPS.includes(topSeg(k)),
    );
    expect(
      show(unexpected),
      "日文新增缺键（请补译，或把段名登记进 JA_KNOWN_GAPS 并说明理由）",
    ).toEqual([]);
    // 清单里已经补掉的段要删掉（棘轮只收紧）
    const stale = JA_KNOWN_GAPS.filter(
      (seg) => !missing.some((k) => topSeg(k) === seg),
    );
    expect(stale, "这些日文段已补译，请从 JA_KNOWN_GAPS 删除").toEqual([]);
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

  it("英文、繁体：没有已知缺口之外的缺键，且占位符一致", () => {
    // 已知缺口（2026-12-13 实测）：魔力流水的类型标签 my.kinds.* 有 16 种只写了
    // 简体。消费点是 my-spark/_parts/ledger-panel.tsx 的
    // `dict.my.kinds[r.kind] ?? t.otherKind` —— 英/繁用户在这 16 种流水上看到
    // 「Other」。只许减不许增：补一条就从这里删一条。
    const KNOWN: Record<string, string[]> = {
      en: [
        "exam_penalty", "levelup", "week", "month", "shop_buy", "voucher",
        "games", "gacha", "fishing", "farm", "bank", "request_refund",
        "bank_auto_deduct", "bonus", "amountbonus", "gift",
      ].map((k) => ["my", "kinds", k].join(SEP)),
      "zh-TW": [
        "exam_penalty", "levelup", "week", "month", "shop_buy", "voucher",
        "games", "gacha", "fishing", "farm", "bank", "request_refund",
        "bank_auto_deduct", "bonus", "amountbonus", "gift",
      ].map((k) => ["my", "kinds", k].join(SEP)),
    };
    // 已知的占位符不一致（2026-12-13 实测，均为既有文案；修一条删一条）：
    //   common.notFoundHintGames（en）   简体 {玩法} 是字面量（中文键名，fmt 不替换），译文同理
    //   shop.ledgerNote（en）             简体两个 {magic}，英文只留一个——语义重复，可接受
    //   games.mole.bombNote（en）         代码 .replace("{n}", 炸弹数)；英文写死 Two ⇒
    //                                     站长改炸弹数后英文数字不对
    //   torrentManage2.delDouble（en）   代码 replaceAll("{magic}")；
    //                                    英文没占位符 ⇒ 不显示货币名
    //   adminForums.catDelNonEmpty（en/繁）经 fmt 渲染并传 name/n；译文用上了这两个值，
    //                                     简体反而没用——译文更好，简体可对齐，不是缺陷
    // 已修：adminTasks.penaltyKinds.spark_fine（en）原为 "{magic} fine"，而两处消费点都是
    //       直接渲染（不经 fmt / magic()），英文后台会原样露出 {magic}。
    const PH_KNOWN: Record<string, string[]> = {
      en: [
        "common.notFoundHintGames",
        "shop.ledgerNote",
        "games.mole.bombNote",
        "torrentManage2.delDouble",
        "adminForums.catDelNonEmpty",
      ].map((p) => p.split(".").join(SEP)),
      "zh-TW": ["adminForums.catDelNonEmpty"].map((p) =>
        p.split(".").join(SEP),
      ),
    };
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
