import { describe, it, expect } from "vitest";
import { ja } from "@/i18n/ja";

/** 日文文案质量守卫（2026-12-13）。
 *
 *  与 dict-key-coverage.test.ts 的分工：那边管「键齐不齐、占位符对不对」，
 *  这边管日文本身的两个质量问题，都是当天实际抓到过的：
 *    1. 同一个概念出现多个译名（从导航点进娱乐屋，页面标题却换了名字）
 *    2. 简体字混进日文值（「签到」「悬赏」这种日文里不这么写的字）
 *
 *  两条都用「黑名单」而不是「白名单」：以后整体改名只需删掉对应行。 */

/** 展平成「路径 → 值」。键名可以带点，所以路径分隔符用 \u0000。 */
const SEP = "\u0000";
function leaves(obj: unknown, prefix = "", out: string[] = []): string[] {
  if (!obj || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const p = prefix ? `${prefix}${SEP}${k}` : k;
    if (v && typeof v === "object") leaves(v, p, out);
    else if (typeof v === "string") out.push(`${p}${SEP}${v}`);
  }
  return out;
}
const ROWS = leaves(ja).map((r) => {
  const i = r.lastIndexOf(SEP);
  return [r.slice(0, i), r.slice(i + 1)] as [string, string];
});
const show = (path: string) => path.split(SEP).join(".");
const topSeg = (path: string) => path.split(SEP)[0];

describe("日文文案质量", () => {
  it("同一概念只有一个译名（旧译名不许回潮）", () => {
    // 2026-12-13 统一：
    //   娱乐屋        → エンタメルーム（nav.games / uxOpt.funHub 一直用它）
    //                 旧：ゲームセンター（games 段 5 处）、エンタメハウス（后台 3 处）
    //   两步验证      → 二段階認証（usercp / review 共 14 处）
    //                 旧：二要素認証（adminUsers 与 2 条 API 文案）
    //   考核（绩效）  → 考課（后台 16 处）
    //                 旧：考核（中文词原样留下）
    const BANNED: [string, RegExp][] = [
      ["娱乐屋的旧译名", /ゲームセンター|エンタメハウス/],
      ["两步验证的旧译名", /二要素認証/],
      ["未翻译的「考核」", /考核/],
    ];
    const hits: string[] = [];
    for (const [path, v] of ROWS) {
      // 键名不是文案：adminNav 里有一个键就叫「考核」（值是 "考課と実績"）。
      // 搜索别名表（nav.alias）是给用户输入用的检索词，多一个词只有好处，豁免。
      if (topSeg(path) === "nav" && path.split(SEP).includes("alias")) continue;
      for (const [name, re] of BANNED) {
        if (re.test(v)) hits.push(`${name}：${show(path)} = ${v}`);
      }
    }
    expect(hits, "日文译名分叉").toEqual([]);
  });

  it("值里不许出现简体专用字", () => {
    // 判据的来历：先按「只在简体出现、不在繁体出现」机械地筛，结果 881 条——
    // 其中绝大多数是日文新字体（数 当 状 画 体 国 学 点…），与简体同形、与
    // 繁体不同，是**正常日文**。所以不能用简繁差集当日文判据。
    // 下表只收「日文里从不这么写」的字，而且每一条都是当天在日文值里实际
    // 抓到的。新抓到一个就加一个；不要凭印象往里加（「点」是日文常用字，
    // 加进去会让几十条正常日文变红）。
    const SIMPLIFIED_ONLY = "签悬产额";
    // 每个字对应的正常日文写法，失败信息里带上，方便直接改
    const FIX: Record<string, string> = {
      签: "チェックイン／追加記録",
      悬: "懸",
      产: "産",
      额: "額",
    };
    const hits: string[] = [];
    for (const [path, v] of ROWS) {
      for (const c of v) {
        if (SIMPLIFIED_ONLY.includes(c)) {
          hits.push(`${show(path)} = ${v}   ← 「${c}」→ ${FIX[c]}`);
          break;
        }
      }
    }
    expect(hits, "日文里混入了简体字").toEqual([]);
  });
});
