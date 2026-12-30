"use client";

/** 种子审核详情弹窗 + 审核按钮流程（admin/page.tsx 的 decide 逻辑外移，
 *  守 300 行门禁）：审核按钮/看详情 → 打开详情弹窗 → 弹窗里通过/拒绝。 */
import { useState } from "react";
import type { useConfirm } from "@/components/ui/use-confirm";
import { ReviewDetailDialog } from "./review-detail-dialog";

export function useReviewFlow(args: {
  doDecide: (id: number, approve: boolean, reason: string) => Promise<void>;
  ask: ReturnType<typeof useConfirm>;
  reasonId: number | null;
  rejectTitle: string;
  rejectLabel: string;
  required: string;
  postponed: boolean;
}) {
  const [detailFor, setDetailFor] = useState<number | null>(null);
  const open = (id: number) => setDetailFor(id);
  function onApprove(id: number) {
    setDetailFor(null);
    void args.doDecide(id, true, "");
  }
  function onReject(id: number) {
    setDetailFor(null);
    if (args.reasonId !== null) {
      void args.doDecide(id, false, "");
      return;
    }
    args.ask.open({
      title: args.rejectTitle,
      label: args.rejectLabel,
      confirmLabel: args.rejectTitle,
      run: (reason) => {
        if (!reason.trim()) throw new Error(args.required);
        return args.doDecide(id, false, reason.trim());
      },
    });
  }
  const dialog = (
    <ReviewDetailDialog
      key={detailFor}
      readOnly={args.postponed || !!args.ask.ask}
      torrentId={detailFor}
      onClose={() => setDetailFor(null)}
      onApprove={onApprove}
      onReject={onReject}
    />
  );
  return { open, dialog };
}
