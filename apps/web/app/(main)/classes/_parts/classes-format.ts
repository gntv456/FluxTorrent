/**
 * 等级要求页纯逻辑（从 app/(main)/classes/page.tsx 按域拆出）：
 * 八维键序、门槛/进度格式化、差值文案。数据类型 ClassRow / ClassesData
 * 一并承载。文案全部来自 dict.classes——本文件不含任何字面文案。
 */

import type { Dict } from "@/i18n/zh-CN";
import { fmt } from "@/i18n/config";

export interface ClassRow {
  id: number;
  name: string;
  /** 这一档有没有升降级规则行；false = 捐赠/任命发放档（如贵宾），
   *  四维是后端 COALESCE 出来的占位 0，不该出现在晋升阶梯里 */
  has_rule: boolean;
  min_uploaded: number;
  min_download_count: number;
  min_seed_hours: number;
  min_account_age_days: number;
  demotable: boolean;
  /** 0501 四维：null = 不参与判定 */
  min_downloaded: number | null;
  min_seed_volume: number | null;
  min_seed_count: number | null;
  min_ratio_bp: number | null;
}
export interface ClassesData {
  me_class: number;
  me_stats: {
    uploaded: number;
    download_count: number;
    seed_hours: number;
    account_age_days: number;
    downloaded: number;
    seed_volume: number;
    seed_count: number;
    ratio_bp: number;
  } | null;
  classes: ClassRow[];
  staff_classes: { id: number; name: string }[];
}

/** 八维键序：与表格列、达标判定一一对应 */
export const DIMS = [
  "uploaded",
  "download_count",
  "seed_hours",
  "account_age_days",
  "downloaded",
  "seed_volume",
  "seed_count",
  "ratio_bp",
] as const;
export type Dim = (typeof DIMS)[number];
export type ClassesDict = Dict["classes"];

/** 八维显示名：表头与进度卡共用同一组键（此前是一串嵌套三元） */
export function dimLabel(c: ClassesDict): Record<Dim, string> {
  return {
    uploaded: c.dimUploaded,
    download_count: c.dimDownloadCount,
    seed_hours: c.dimSeedHours,
    account_age_days: c.dimAccountAge,
    downloaded: c.dimDownloaded,
    seed_volume: c.dimSeedVolume,
    seed_count: c.dimSeedCount,
    ratio_bp: c.dimRatio,
  };
}

export function fmtBytes(n: number): string {
  if (n <= 0) return "—";
  const gb = n / 1024 / 1024 / 1024;
  if (gb >= 1024) return `${(gb / 1024).toFixed(0)} TB`;
  return `${gb >= 100 ? gb.toFixed(0) : gb.toFixed(1)} GB`;
}
export const fmtNum = (n: number) => (n > 0 ? n.toLocaleString() : "—");
/** 0501 可空门槛：null = 未启用该维度 */
export const fmtOptBytes = (n: number | null) =>
  n === null ? "—" : fmtBytes(n);
export const fmtOptRatio = (bp: number | null) =>
  bp === null || bp <= 0 ? "—" : (bp / 10000).toFixed(2);
export function fmtVal(c: ClassesDict, dim: Dim, n: number): string {
  if (dim === "uploaded" || dim === "downloaded" || dim === "seed_volume")
    return fmtBytes(n);
  if (dim === "ratio_bp")
    return n >= Number.MAX_SAFE_INTEGER ? "∞" : (n / 10000).toFixed(2);
  if (dim === "seed_count") return fmtNum(n);
  if (dim === "seed_hours") return n > 0 ? `${n.toLocaleString()} h` : "—";
  if (dim === "account_age_days")
    return n > 0 ? fmt(c.days, { n: n.toLocaleString() }) : "—";
  return fmtNum(n);
}
/** 差值文案：已达标本地表 NULL，由调用方渲染达标标 */
export function fmtGap(c: ClassesDict, dim: Dim, need: number): string {
  if (dim === "uploaded" || dim === "downloaded" || dim === "seed_volume") {
    const gb = need / 1024 / 1024 / 1024;
    return gb >= 1024
      ? fmt(c.gapBytes, { n: (gb / 1024).toFixed(1), unit: "TB" })
      : fmt(c.gapBytes, {
          n: gb >= 100 ? gb.toFixed(0) : gb.toFixed(1),
          unit: "GB",
        });
  }
  if (dim === "seed_hours")
    return fmt(c.gapHours, { n: need.toLocaleString() });
  if (dim === "account_age_days")
    return fmt(c.gapDays, {
      n: need.toLocaleString(),
      m: Math.ceil(need / 30),
    });
  return fmt(c.gapCount, { n: need.toLocaleString() });
}
