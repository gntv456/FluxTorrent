"use client";

/**
 * 信箱的两个删除确认（2026-12-23 重设计）：单条 / 批量。从 mail-shell 拆出
 * 守 300 行门禁——文案与 props 一字未改。
 */

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useI18n } from "@/i18n/client";

export function MailDeleteConfirms({
  askDelete,
  bulkOpen,
  bulkN,
  busy,
  onCancelSingle,
  onConfirmSingle,
  onCloseBulk,
  onConfirmBulk,
}: {
  /** 单条删除待确认的消息 id（null = 不显示） */
  askDelete: number | null;
  bulkOpen: boolean;
  bulkN: number;
  busy: boolean;
  onCancelSingle: () => void;
  onConfirmSingle: () => void;
  onCloseBulk: () => void;
  onConfirmBulk: () => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  return (
    <>
      <ConfirmDialog
        open={askDelete !== null}
        onClose={onCancelSingle}
        onConfirm={onConfirmSingle}
        tone="danger"
        title={t.delete}
        message={t.deleteSelConfirm.replace("{n}", "1")}
        busy={busy}
      />
      <ConfirmDialog
        open={bulkOpen}
        onClose={onCloseBulk}
        onConfirm={onConfirmBulk}
        tone="danger"
        title={t.deleteSelTitle}
        message={t.deleteSelConfirm.replace("{n}", String(bulkN))}
        busy={busy}
      />
    </>
  );
}
