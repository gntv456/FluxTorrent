"use client";

/**
 * 抽卡记录导出拆件（gacha-stage 行数门）：复制到剪贴板 + CSV 文件下载。
 * 字段与 POST /gacha/draw 的 rows[] 一致，不做二次加工（导出弹窗同口径）。
 * recent 为空时由调用侧控制禁用。
 */
import type { StageRecent } from "@/components/gacha/stage-types";

const HEAD = "seq,type,rarity,shards,wasPity,pityAt,drawnAt";

function csvOf(recent: StageRecent[]): string {
  const body = recent
    .slice()
    .reverse()
    .map((r) =>
      [
        r.seq,
        r.type,
        r.r ?? "",
        r.shards,
        r.wasPity ? 1 : 0,
        r.pityAt ?? "",
        r.drawnAt ?? "",
      ].join(","),
    )
    .join("\n");
  return `${HEAD}\n${body}`;
}

export async function copyCsv(
  recent: StageRecent[],
  onOk: () => void,
  onFail: () => void,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(csvOf(recent));
    onOk();
  } catch {
    onFail();
  }
}

export function downloadCsv(recent: StageRecent[]): void {
  const url = URL.createObjectURL(
    new Blob([csvOf(recent)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `gacha-records-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
