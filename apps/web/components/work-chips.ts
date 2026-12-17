/**
 * 作品聚合视图的「片名 → 徽标」解析（样图：4K / WEB-DL / H.265 / AAC / HDR / 中字）。
 *
 * 解析表本体已抽到 `lib/release-name.ts`（资源库种子行与作品卡共用一套正则，
 * 同一颗种子两处必须显示相同规格）；本文件再导出以维持既有导入路径，并
 * 保留作品标题归一化（workTitle / workDisplayTitle）——那不是发布名解析。
 */

import { nameChips } from "@/lib/release-name";

export { nameChips };
export type { NameChip } from "@/lib/release-name";

/** 展示口径「片名（年份）」（2026-11-01 站长定调）：三视图统一。
 *  年份缺失就只显示片名；片名本身已含括年份时不再重复追加。 */
export function workDisplayTitle(
  title: string,
  year?: number | null,
): string {
  if (!year) return title;
  return /\((19|20)\d{2}\)/.test(title) ? title : `${title}（${year}）`;
}

/** 作品名：切掉「｜」后的副题；去掉前导的【官种】/[组] 等标签；
 *  纯英文的 dot 名把点换成空格（读起来才像片名）。 */
export function workTitle(name: string): string {
  const base = name.split("\uff5c")[0].split("|")[0].trim();
  const stripped = base
    .replace(/^(?:[\[\(（【][^\]\)）】]*[\]\)）】]\s*)+/, "")
    .trim();
  const title = stripped || base;
  // 含中文就原样（中文片名里的点通常是分隔符，换了反而怪）
  if (/[\u4e00-\u9fa5]/.test(title)) return title;
  return title.replace(/[._]+/g, " ").trim();
}

/** 促销 → chip 样式（免费绿系、2x 暖系、其余蓝系）；种子行共用 */
export function promoCls(promotion: string | null): string {
  if (promotion === "free" || promotion === "x2free") return "wk-cfree";
  if (promotion === "x2" || promotion === "x2half") return "wk-cep";
  return "wk-cweb";
}
