"use client";

/**
 * 拯救区行尾附加列（2026-11-29 站长口径：拯救区列表与资源库完全同款，
 * 本件只提供「认领」那一列——由 TorrentsTable 的 rowExtra 槽渲染在
 * 数字列后、行为列前；card/poster 视图与资源库完全一致不带该列）。
 * 认领前确认走 useConfirm（danger：认领即担 H&R 义务），成功后整页
 * 刷新让其它行/我的任务同步（与列设置保存同款策略）。
 */

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/api-client";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";
import { RES_CLAIM_BTN, RES_CLAIMED_TXT } from "@/lib/ui-classes";

export function ResClaimExtra({ torrentId }: { torrentId: number }) {
  const { dict, currency } = useI18n();
  const t = dict.resurrect;
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [claimedTxt, setClaimedTxt] = useState<string | null>(null);

  useEffect(() => {
    try {
      const v = sessionStorage.getItem(`res-claimed-${torrentId}`);
      if (v) setClaimedTxt(v);
    } catch {
      /* 隐私模式忽略 */
    }
  }, [torrentId]);

  const open = confirm.open;
  const doClaim = () => {
    open({
      title: t.claimBtn,
      message: t.deadNote,
      tone: "danger",
      confirmLabel: t.claimBtn,
      run: async () => {
        setBusy(true);
        try {
          const r = await api.post<{ required_hours: number }>(
            "/api/v1/resurrections/claim",
            { torrent_id: torrentId },
          );
          const text = t.claimed
            .replace("{hours}", String(r.required_hours))
            .replace("{reward}", t.reward)
            .replaceAll("{magic}", currency);
          setClaimedTxt(text);
          try {
            sessionStorage.setItem(`res-claimed-${torrentId}`, text);
          } catch {
            /* ignore */
          }
          setTimeout(() => location.reload(), 1200);
          return true;
        } finally {
          setBusy(false);
        }
      },
      errorText: t.claimFailed,
    });
  };

  if (claimedTxt) {
    return (
      <td className="torrents-td-claim">
        <span className={RES_CLAIMED_TXT}>{claimedTxt}</span>
      </td>
    );
  }
  return (
    <td className="torrents-td-claim">
      <button
        type="button"
        disabled={busy}
        onClick={doClaim}
        className={RES_CLAIM_BTN}
      >
        {t.claimBtn}
      </button>
      <AskDialog {...confirm} />
    </td>
  );
}
