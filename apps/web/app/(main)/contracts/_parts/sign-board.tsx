"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { fmt } from "@/i18n/config";
import { useI18n } from "@/i18n/client";
import { BTN_SM_BOLD } from "@/lib/ui-classes";
import { RenewButtons } from "./renew-buttons";
import type { Dict } from "@/i18n/zh-CN";

interface Tier {
  kind: string;
  label: string;
  target: number;
  reward: number;
  penalty: number;
  sort: number;
}

export interface TiersResp {
  enabled: boolean;
  eligible: boolean;
  progress: null | {
    kind: string;
    target: number;
    current: number;
    recorded: number;
  };
  tiers: Tier[];
}

/** 当月进行中的契约（/contracts/mine 里 status=open 的行）。
 *  签约台靠它知道两件事：哪个类型已签、签的哪档、自动续约开没开——
 *  最后这项 /contracts/tiers 不返回。做种与发布各至多一份。 */
export type OpenContract = {
  kind: string;
  target: number;
  auto_renew: boolean;
};

/** 契约签约台：价目卡 + 当月进度 + 签约/续约动作。
 *  计量口径随卡公示（产品体检 A1：近似口径罚款的投诉源之一是
 *  「不知道怎么算」——seed=月内日均做种体积，publish=月内过审发种数）。
 *
 *  当月已签的类型档位就定了（后端同月只翻自动续约、不换档）：那张卡上
 *  不再摆「签约」，换成写明作用的自动续约开关；同类型的其他档位去掉
 *  按钮、淡化并说明原因。此前两个按钮对已签的月也照常响应，且都报
 *  「签约成功」——点 2TB 想升档的人以为签上了，实际只是把 1TB 的
 *  自动续约关了。open 只含**当月**的行（见 page.tsx）。 */
export function ContractSignBoard({
  tiers,
  open,
  dict,
}: {
  tiers: TiersResp;
  open: OpenContract[];
  dict: Dict;
}) {
  const t = dict.contracts;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  async function sign(kind: string, target: number, autoRenew: boolean) {
    setBusy(`${kind}:${target}:${autoRenew ? "on" : "off"}`);
    setErr(null);
    setOkMsg(null);
    try {
      await api.post("/api/v1/contracts/sign", {
        kind,
        target,
        auto_renew: autoRenew,
      });
      // 已签的月点按钮只翻自动续约、档位不变——这时报「签约成功」会让人
      // 以为换档成功了。
      const signedKind = open.some((o) => o.kind === kind);
      setOkMsg(signedKind ? t.renewChanged : t.signedOk);
      router.refresh();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : t.signFailed);
    } finally {
      setBusy(null);
    }
  }

  const seeds = tiers.tiers.filter((x) => x.kind === "seed");
  const pubs = tiers.tiers.filter((x) => x.kind === "publish");
  // 这张卡所属类型当月已签的那份契约（没签 = undefined）
  const signedOf = (x: Tier) => open.find((o) => o.kind === x.kind);
  // 已签、但档位不在当前价目里的契约：站长停用或改过那一档后会出现。
  // 逐卡比对找不到它 ⇒ 价目卡全是「锁定」、没有一个开关——用户当月明明
  // 签了约却关不掉自动续约。这些契约单独补一张卡（见下方 orphanCards）。
  const listedTargets = new Set(
    tiers.tiers.map((x) => `${x.kind}:${x.target}`),
  );
  const orphanCards = open.filter(
    (o) => !listedTargets.has(`${o.kind}:${o.target}`),
  );
  const pct = tiers.progress
    ? Math.min(
        100,
        Math.round((tiers.progress.current / tiers.progress.target) * 100),
      )
    : 0;

  return (
    <section className="brand-panel p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{t.boardTitle}</h2>
        <p className="text-sm opacity-70">{t.caliber}</p>
      </div>
      {!tiers.enabled && <p className="text-sm">{t.disabled}</p>}
      {tiers.enabled && !tiers.eligible && (
        <p className="text-sm">{t.notEligible}</p>
      )}
      {tiers.progress && (
        <div className="flex flex-col gap-1">
          <div className="flex justify-between text-sm">
            <span>
              {tiers.progress.kind === "publish"
                ? t.progressPublish
                : t.progressSeed}
            </span>
            <span aria-label={t.progressLabel}>
              {tiers.progress.kind === "publish"
                ? tiers.progress.current
                : fmtBytes(tiers.progress.current, dict)}{" "}
              /{" "}
              {tiers.progress.kind === "publish"
                ? tiers.progress.target
                : fmtBytes(tiers.progress.target, dict)}
            </span>
          </div>
          <div
            className="h-2 rounded bg-[var(--surface-sunken)]"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-2 rounded" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      {err && (
        <p className="text-sm" role="alert">
          {err}
        </p>
      )}
      {okMsg && <p className="text-sm">{okMsg}</p>}
      {orphanCards.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">{t.signedTierTitle}</h3>
          {orphanCards.map((o) => (
            <div
              key={`signed:${o.kind}:${o.target}`}
              className="rounded border p-3 flex flex-col gap-2
                border-[var(--line)]"
            >
              <p className="text-xs">
                {fmt(t.lockedNote, {
                  tier: fmtTarget(
                    { ...o, label: "", reward: 0, penalty: 0, sort: 0 },
                    dict,
                  ),
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <RenewButtons
                  kind={o.kind}
                  target={o.target}
                  renew={o.auto_renew}
                  busy={busy}
                  onSign={sign}
                  labels={{
                    on: t.renewOn,
                    off: t.renewOff,
                    signing: t.signing,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        {[
          { list: seeds, title: t.seedTiers },
          { list: pubs, title: t.publishTiers },
        ].map(({ list, title }) => (
          <div key={title} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{title}</h3>
            {list.map((x) => {
              const mine = signedOf(x);
              const signed = !!mine && mine.target === x.target;
              const locked = !!mine && !signed;
              const renew = mine?.auto_renew === true;
              return (
                <div
                  key={`${x.kind}:${x.target}`}
                  className="rounded border p-3 flex flex-col gap-2
                    border-[var(--line)]"
                >
                  {/* 锁定卡不用整体透明度：那会把「换档要等下月」这句说明
                      一起压到对比度不足——只淡化档位名与奖罚两行。 */}
                  <div
                    className={`flex justify-between text-sm font-medium${
                      locked ? " text-sub" : ""
                    }`}
                  >
                    <span>{x.label}</span>
                    <span>{fmtTarget(x, dict)}</span>
                  </div>
                  <p
                    className={`text-xs ${locked ? "text-sub" : "opacity-70"}`}
                  >
                    {t.reward} +{x.reward} · {t.penalty} -{x.penalty}
                  </p>
                  {signed && (
                    <p className="text-xs">
                      {fmt(t.lockedNote, { tier: fmtTarget(x, dict) })}
                    </p>
                  )}
                  {locked && (
                    <p className="text-xs">
                      {fmt(t.lockedOther, {
                        tier: fmtTarget(
                          { ...x, target: mine.target },
                          dict,
                        ),
                      })}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {signed && (
                      <RenewButtons
                        kind={x.kind}
                        target={x.target}
                        renew={renew}
                        busy={busy}
                        onSign={sign}
                        labels={{
                          on: t.renewOn,
                          off: t.renewOff,
                          signing: t.signing,
                        }}
                      />
                    )}
                    {!signed && !locked && (
                      <>
                        <button
                          type="button"
                          className={`${BTN_SM_BOLD} min-h-[44px]`}
                          disabled={!tiers.eligible || busy !== null}
                          onClick={() => sign(x.kind, x.target, false)}
                        >
                          {busy === `${x.kind}:${x.target}:off`
                            ? t.signing
                            : t.sign}
                        </button>
                        <button
                          type="button"
                          className="min-h-[44px] px-3 text-sm"
                          disabled={!tiers.eligible || busy !== null}
                          onClick={() => sign(x.kind, x.target, true)}
                        >
                          {busy === `${x.kind}:${x.target}:on`
                            ? t.signing
                            : t.signAuto}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function fmtTarget(x: Tier, _dict: Dict): string {
  return x.kind === "publish" ? `${x.target}` : fmtBytes(x.target, _dict);
}

function fmtBytes(n: number, _dict: Dict): string {
  const gb = 1024 ** 3;
  if (n >= 1024 * gb) return `${(n / (1024 * gb)).toFixed(0)} TB`;
  if (n >= gb) return `${(n / gb).toFixed(0)} GB`;
  return `${n}`;
}
