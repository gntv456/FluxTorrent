"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { apiErrorMessage, useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import {
  DIMS,
  dimLabel,
  fmtBytes,
  fmtGap,
  fmtNum,
  fmtOptBytes,
  fmtOptRatio,
  fmtVal,
  type ClassesData,
  type ClassesDict,
  type Dim,
} from "./_parts/classes-format";

/** P2 触点 #2：等级要求公开页（0226，UNIT3D /groups/requirements 口径）。
 *  消费 GET /api/v1/classes——门槛八维（0501 前四维+新四维）+ 特权名。
 *  E3 进度卡：启用维度的当前值 vs 下一级门槛达标矩阵 + 差值。
 *  2026-12-12 多语言化：文案全部走 dict.classes；八维键序、门槛/进度
 *  格式化与差值算式拆到 ./_parts/classes-format.ts（纯逻辑，可单测）。 */

/** 我的进度卡：下一级八维达标矩阵 */
function ProgressCard({ d, txt }: { d: ClassesData; txt: ClassesDict }) {
  const s = d.me_stats;
  if (!s) return null;
  const label = dimLabel(txt);
  const next = d.classes.find((c) => c.id === d.me_class + 1);
  const cur = d.classes.find((c) => c.id === d.me_class);
  const curName = cur?.name ?? `LV${d.me_class}`;
  if (!next) {
    return (
      <div className="brand-panel mt-4 p-4 text-sm">
        {fmt(txt.maxLevel, { name: curName })}
      </div>
    );
  }
  const mine: Record<Dim, number> = {
    uploaded: s.uploaded,
    download_count: s.download_count,
    seed_hours: s.seed_hours,
    account_age_days: s.account_age_days,
    downloaded: s.downloaded,
    seed_volume: s.seed_volume,
    seed_count: s.seed_count,
    ratio_bp: s.ratio_bp >= 2147483647
      ? Number.MAX_SAFE_INTEGER
      : s.ratio_bp,
  };
  const need: Record<Dim, number | null> = {
    uploaded: next.min_uploaded,
    download_count: next.min_download_count,
    seed_hours: next.min_seed_hours,
    account_age_days: next.min_account_age_days,
    // 0501 四维：null = 站点未启用，不进达标矩阵
    downloaded: next.min_downloaded,
    seed_volume: next.min_seed_volume,
    seed_count: next.min_seed_count,
    ratio_bp: next.min_ratio_bp,
  };
  const active = DIMS.filter((k) => need[k] !== null);
  const met = active.filter((k) => mine[k] >= (need[k] as number)).length;
  return (
    <div className="brand-panel mt-4 p-4">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium">
          {fmt(txt.progress, { cur: curName, next: next.name })}
        </p>
        <p className="text-xs text-sub">
          {fmt(txt.metCount, { met, total: active.length })}
        </p>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {active.map((k) => {
          const nk = need[k] as number;
          const ok = mine[k] >= nk;
          const pct =
            nk > 0 ? Math.min(100, (mine[k] / nk) * 100) : 100;
          return (
            <div key={k} className="rounded-lg border border-line/50 p-3">
              {/* 放得下时左右各一端；放不下（长文案的窄列）时差值整体
                  落到第二行，不在两段文字内部硬折 */}
              <div
                className="flex flex-wrap items-center justify-between
                  gap-y-0.5 text-xs"
              >
                <span className="text-sub">{label[k]}</span>
                <span className={ok ? "text-accent" : "text-sub"}>
                  {ok ? txt.met : fmtGap(txt, k, nk - mine[k])}
                </span>
              </div>
              <progress
                className="mt-2 h-1.5 w-full accent-[var(--compat)]"
                aria-label={label[k]}
                value={pct}
                max={100}
              />
              <p className="mt-1 font-mono text-xs text-sub">
                {fmtVal(txt, k, mine[k])} / {fmtVal(txt, k, nk)}
              </p>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-sub">
        {met === active.length ? txt.allMetNote : txt.notAllMetNote}
      </p>
    </div>
  );
}

export default function ClassesPage() {
  const { dict } = useI18n();
  const txt = dict.classes;
  const [d, setD] = useState<ClassesData | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api
      .get<ClassesData>("/api/v1/classes")
      .then(setD)
      .catch((e) => setErr(apiErrorMessage(dict, e)));
  }, [dict]);

  if (err) {
    return (
      <p className="py-8 text-center text-[var(--danger-text)]">{err}</p>
    );
  }
  if (!d) return <p className="py-8 text-center text-sub">…</p>;

  // 阶梯只画有规则行的档；贵宾一类「捐赠/任命发放」档另起一句说明，
  // 否则成员在自动晋升表里看到一排破折号，读到的是「贵宾零门槛」
  const ladder = d.classes.filter((c) => c.has_rule);
  const granted = d.classes.filter((c) => !c.has_rule);
  const label = dimLabel(txt);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="font-display text-xl">{txt.title}</h1>
      <p className="mt-1 text-xs text-sub">{txt.autoPromoteNote}</p>
      <ProgressCard d={d} txt={txt} />
      <div className="brand-panel mt-4 overflow-x-auto">
        <table className="classes-ladder w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-sub">
              <th scope="col" className="px-3 py-2">
                {txt.colClass}
              </th>
              {DIMS.map((k) => (
                <th scope="col" key={k} className="px-3 py-2">
                  {label[k]}
                </th>
              ))}
              <th scope="col" className="px-3 py-2">
                {txt.colDemote}
              </th>
            </tr>
          </thead>
          <tbody>
            {ladder.map((c) => (
              <tr
                key={c.id}
                className={`border-b border-line/50 ${
                  c.id === d.me_class ? "bg-accent/10 font-medium" : ""
                }`}
              >
                <td className="px-3 py-2">
                  {c.name}
                  {c.id === d.me_class && (
                    <span className="ml-2 text-xs text-accent">
                      {txt.current}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtBytes(c.min_uploaded)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtNum(c.min_download_count)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtVal(txt, "seed_hours", c.min_seed_hours)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtVal(txt, "account_age_days", c.min_account_age_days)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtOptBytes(c.min_downloaded)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtOptBytes(c.min_seed_volume)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtNum(c.min_seed_count ?? 0)}
                </td>
                <td className="px-3 py-2 font-mono">
                  {fmtOptRatio(c.min_ratio_bp)}
                </td>
                <td className="px-3 py-2 text-xs">
                  {c.demotable ? txt.demotable : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {granted.length > 0 && (
        <p className="mt-3 text-xs text-sub">
          {fmt(txt.grantedLine, {
            names: granted.map((g) => g.name).join(" / "),
          })}
        </p>
      )}
      {d.staff_classes.length > 0 && (
        <p className="mt-3 text-xs text-sub">
          {fmt(txt.staffLine, {
            names: d.staff_classes.map((s) => s.name).join(" / "),
          })}
        </p>
      )}
    </div>
  );
}
