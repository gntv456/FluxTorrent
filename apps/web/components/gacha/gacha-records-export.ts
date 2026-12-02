"use client";

/**
 * 抽卡记录导出拆件（gacha-stage 行数门）：复制到剪贴板 + CSV 文件下载。
 *
 * 字段以 /gacha/me 的 recent[] 为准（2026-12-01 审计 P2-9）：原先只导
 * seq/type/rarity/shards/wasPity/pityAt/drawnAt，玩家拿着 CSV 找客服
 * 申诉「这张卡哪来的」时对不上卡与池——banner 与 card_id 后端早就在
 * 下发了，导出侧漏掉。现补 isNew/bannerId/cardId 三列（列头保持 ASCII，
 * Excel 直接打开不乱码）。
 */
import type { StageRecent } from "@/components/gacha/stage-types";

const HEAD =
  "seq,type,rarity,shards,wasPity,pityAt,isNew,bannerId,cardId,drawnAt";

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
        r.isNew ? 1 : 0,
        r.bannerId ?? "",
        r.cardId ?? "",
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
