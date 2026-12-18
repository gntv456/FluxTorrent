"use client";

/** 种子详情页的审核操作条（仅 staff 渲染，page.tsx 用 isStaff 把关）。
 *  审核 = 打开裁决面板（通过 / 拒绝 / 暂缓）；一键通过 = 直接 approve。
 *  全部走后端 /api/v1/admin/reviews/*（权限由后端 torrent.review 校验）。 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";

export function TorrentReviewBar({
  id,
  status,
}: {
  id: number;
  status: number;
}) {
  const { dict } = useI18n();
  const a = dict.admin as unknown as Record<string, string>;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  if (status !== 0) return null;

  async function post(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      await api.post(path, { torrent_id: id, ...body });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : a.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  const decide = (approve: boolean) => {
    if (!approve && !reason.trim()) {
      setMsg(a.rejectReason);
      return;
    }
    void post("/api/v1/admin/reviews/decide", {
      approve,
      reason: approve ? "" : reason.trim(),
    });
  };

  return (
    <div
      className={
        "mb-2 flex flex-wrap items-center gap-2 rounded border " +
        "border-line p-2"
      }
    >
      <button
        type="button"
        className="ui-btn ui-btn--secondary ui-btn--sm ui-btn--pill"
        onClick={() => setOpen(true)}
      >
        {a.review}
      </button>
      <button
        type="button"
        className="ui-btn ui-btn--primary ui-btn--sm ui-btn--pill"
        disabled={busy}
        onClick={() =>
          void post("/api/v1/admin/reviews/decide", {
            approve: true,
            reason: "",
          })
        }
      >
        {a.quickApprove}
      </button>
      {msg && <span role="alert" className="text-xs">{msg}</span>}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={a.review}
      >
        <div className="flex flex-col gap-2">
          {msg && <p role="alert" className="text-xs">{msg}</p>}
          <textarea
            className="min-h-20 rounded border border-line px-2 text-xs"
            placeholder={a.rejectReason}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              className="ui-btn ui-btn--primary ui-btn--sm"
              onClick={() => decide(true)}
            >
              {a.approve}
            </button>
            <button
              type="button"
              disabled={busy}
              className="ui-btn ui-btn--danger ui-btn--sm"
              onClick={() => decide(false)}
            >
              {a.reject}
            </button>
            <button
              type="button"
              disabled={busy}
              className="ui-btn ui-btn--secondary ui-btn--sm"
              onClick={() =>
                void post("/api/v1/admin/reviews/postpone", {
                  reason: reason.trim(),
                })
              }
            >
              {a.postpone}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}