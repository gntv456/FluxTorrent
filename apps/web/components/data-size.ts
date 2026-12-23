/** 带单位的数据量输入（2026-12-23）：站长反馈「管理设置上传量/下载量
 *  只能填字节，换算太麻烦」。这里只放纯函数：解析（数字 + 单位 → 字节）
 *  与预览格式化；UI 在 ./data-size-field.tsx。
 *
 *  口径：二进制单位（1 GB = 1024³ 字节），与站内 fmtBytes 同一把尺；
 *  精度到整数字节（后端 i64 字节），换算结果四舍五入。 */

export const DATA_SIZE_UNITS = ["MB", "GB", "TB"] as const;
export type DataSizeUnit = (typeof DATA_SIZE_UNITS)[number];

const UNIT_BYTES: Record<DataSizeUnit, number> = {
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
};

export const DEFAULT_DATA_SIZE_UNIT: DataSizeUnit = "GB";

/** 把输入框里的文本解析成字节数。
 *
 *  接受：`50`、`50.5`、`-1.5`（减少）、带前导/尾随空白、全角数字/小数点。
 *  空串视为 0（表单初值是 "0"；清空 = 不调整）。
 *  非法输入（多个小数点、字母、NaN/Infinity）返回 null——调用方据此
 *  禁用提交并提示，而不是悄悄按 0 发出去。 */
export function parseDataSize(
  raw: string,
  unit: DataSizeUnit,
): number | null {
  const s = raw
    .trim()
    // 全角数字/小数点/负号 → 半角（中文输入法下的常见误触）
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/．/g, ".")
    .replace(/－/g, "-");
  if (s === "") return 0;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const bytes = Math.round(n * UNIT_BYTES[unit]);
  // 后端是 i64；超出安全整数范围就已经不是人能输入的量级了，按非法处理
  return Number.isSafeInteger(bytes) ? bytes : null;
}

/** 字节数 → 人读预览（`fmtBytes` 只给到 0.01，小量会显示 0.00 KB）。
 *  0 显示 "0"；其余按 fmtBytes 口径（KB/MB/GB/TB）。 */
export function previewDataSize(
  bytes: number,
  fmtBytes: (n: number) => string,
): string {
  if (bytes === 0) return "0";
  const abs = Math.abs(bytes);
  const sign = bytes < 0 ? "-" : "";
  return abs < 1024 ? `${bytes} B` : sign + fmtBytes(abs);
}
