"use client";

import { BTN_SM_BOLD, BTN_SM_SKY } from "@/lib/ui-classes";

/** 自动续约开关（契约签约台，已签档位专用）。
 *
 *  两个按钮各代表一种状态，当前生效的那个是按下态；点哪个 = 把自动
 *  续约设成哪个，档位不变（后端同月不换档）。已签卡与「已签但不在价目
 *  里」的补卡共用（2026-12-13 从 sign-board.tsx 拆出守 300 行门禁）。 */
export function RenewButtons({
  kind,
  target,
  renew,
  busy,
  onSign,
  labels,
}: {
  kind: string;
  target: number;
  renew: boolean;
  busy: string | null;
  onSign: (kind: string, target: number, autoRenew: boolean) => void;
  labels: { on: string; off: string; signing: string };
}) {
  const idle = busy === null;
  return (
    <>
      <button
        type="button"
        className={
          renew ? `${BTN_SM_BOLD} min-h-[44px]` : `${BTN_SM_SKY} min-h-[44px]`
        }
        aria-pressed={!renew}
        disabled={!idle}
        onClick={() => onSign(kind, target, false)}
      >
        {busy === `${kind}:${target}:off` ? labels.signing : labels.off}
      </button>
      <button
        type="button"
        className={
          renew ? `${BTN_SM_SKY} min-h-[44px]` : `${BTN_SM_BOLD} min-h-[44px]`
        }
        aria-pressed={renew}
        disabled={!idle}
        onClick={() => onSign(kind, target, true)}
      >
        {busy === `${kind}:${target}:on` ? labels.signing : labels.on}
      </button>
    </>
  );
}
