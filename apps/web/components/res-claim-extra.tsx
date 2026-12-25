"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { api } from "@/lib/api-client";
import { useConfirm, AskDialog } from "@/components/ui/use-confirm";
import { toast } from "@/components/ui/toast";
import { RES_CLAIM_BTN } from "@/lib/ui-classes";

export function ResClaimExtra({
  torrentId,
  hours,
  sparks,
}: {
  torrentId: number;
  hours: number;
  sparks: number;
}) {
  const { dict, currency } = useI18n();
  const t = dict.resurrect;
  const confirm = useConfirm();
  const router = useRouter();
  const [claimed, setClaimed] = useState(false);

  const contract = (h: number, amount: number) =>
    fmt(t.contract, { h, sparks: amount, magic: currency });

  const doClaim = () => {
    confirm.open({
      title: t.claimBtn,
      message: contract(hours, sparks),
      confirmLabel: t.claimBtn,
      run: async () => {
        try {
          const r = await api.post<{
            required_hours: number;
            reward_sparks?: number;
          }>("/api/v1/resurrections/claim", { torrent_id: torrentId });
          setClaimed(true);
          toast.success(t.claimSuccess, {
            desc: contract(r.required_hours, r.reward_sparks ?? sparks),
            action: {
              label: t.mine,
              onClick: () => router.push("/resurrections?tab=mine"),
            },
          });
          router.refresh();
        } catch (e) {
          throw new Error(apiErrorMessage(dict, e));
        }
      },
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <button
        type="button"
        disabled={claimed || confirm.busy}
        onClick={doClaim}
        className={RES_CLAIM_BTN}
      >
        {claimed ? t.claimSuccess : t.claimBtn}
      </button>
      <small
        className="text-xs text-sub"
        title={contract(hours, sparks)}
      >
        {fmt(t.contractShort, { h: hours, sparks, magic: currency })}
      </small>
      <AskDialog {...confirm} />
    </div>
  );
}
