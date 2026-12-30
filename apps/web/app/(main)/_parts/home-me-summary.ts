/** 首页移动数据条（M3）四格文本。
 *
 * 口径只有一条：字节走 `formatBytes`、分享率走 `formatRatio`，与电脑端右上
 * 角（`components/user-menu.tsx` 两处）读的是同一支函数。
 *
 * 此前这里自己写 `${bytes / 1e9}G`：按 1000³ 折算却标着 G，与站内其余十几
 * 处按 1024³ 的读法分叉——同一账号 5 GiB 上传，电脑显示「5.0 GB」、手机显示
 * 「5.4G」（多报 7.4%）；下载 30 MiB 显示「0.0G」，即「明明下载过，屏上是没有」。
 */
import { formatBytes, formatRatio } from "@/lib/format";

/** 仅投影首页需要的 /me/overview 字段，不把其它个人资料透传到客户端。 */
export interface HomeMeRaw {
  id?: number;
  username?: string;
  uploaded?: number;
  downloaded?: number;
  spark_balance?: number;
  seeding?: number;
  hr_unresolved?: number;
}

export interface HomeMeSummary {
  id?: number;
  username?: string;
  seeding?: number;
  /** 仅统计本人未处理的 H&R；旧版接口缺字段时不能推断为零。 */
  hr?: number;
  uploaded: string;
  downloaded: string;
  ratio: string;
  spark: string;
  /** 分享率**数值**（null = 还没下载过，formatRatio 口径下是 INF）。
   *  仪表盘要拿它跟站点的处置线比，只给格式化字符串不够用。 */
  ratioValue: number | null;
}

export function homeMeSummary(
  ov: HomeMeRaw | null,
  locale: string,
): HomeMeSummary | null {
  if (!ov) return null;
  const up = ov.uploaded ?? 0;
  const down = ov.downloaded ?? 0;
  return {
    id: ov.id,
    username: ov.username,
    seeding: ov.seeding,
    hr: ov.hr_unresolved,
    uploaded: formatBytes(up),
    downloaded: formatBytes(down),
    ratio: formatRatio(up, down),
    spark: (ov.spark_balance ?? 0).toLocaleString(locale),
    ratioValue: down === 0 ? null : up / down,
  };
}

/** 处置依据是精确值。接近阈值时增加有效位，避免「0.40 低于 0.40，还差 0.00」。 */
export function ratioWatch(
  me: HomeMeSummary,
  threshold?: number | null,
) {
  const ratio = me.ratioValue;
  if (ratio == null || !Number.isFinite(ratio) || threshold == null ||
      !Number.isFinite(threshold) || threshold <= 0) return null;
  const gap = threshold - ratio;
  const line = Number(threshold.toFixed(2)) === threshold
    ? threshold.toFixed(2)
    : String(threshold);
  let digits = Math.max(2, line.split(".")[1]?.length ?? 0);
  // 分别四舍五入时，0.125 + 0.375 会变成 0.13 + 0.38，与阈值 0.50 对不上。
  while (digits < 6 && gap > 0) {
    const display = Number(ratio.toFixed(digits));
    const remaining = Number(gap.toFixed(digits));
    if (display < threshold && remaining > 0 &&
        (display + remaining).toFixed(digits) === threshold.toFixed(digits)) {
      break;
    }
    digits++;
  }
  const value = gap > 0 && ratio.toFixed(digits) === threshold.toFixed(digits)
    ? `<${line}`
    : digits > 2 ? ratio.toFixed(digits) : me.ratio;
  return {
    low: gap > 0,
    value,
    line,
    gap: gap > 0 && Number(gap.toFixed(digits)) === 0
      ? "<0.000001" : Math.max(0, gap).toFixed(digits),
    pct: Math.max(0, Math.min(100, (ratio / (threshold * 1.5)) * 100)),
  };
}
