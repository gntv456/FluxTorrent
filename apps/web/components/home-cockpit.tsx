"use client";

import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { fmt, fmtCur } from "@/i18n/config";
import {
  ratioWatch,
  type HomeMeSummary,
} from "@/app/(main)/_parts/home-me-summary";
import type { HomeData } from "@/components/home-data";
import { attOf, todayReward } from "@/components/attendance";

export type CockpitMe = HomeMeSummary;

function Stat({
  href,
  label,
  value,
  unit,
  watch,
}: {
  href: string;
  label: string;
  value: string;
  unit?: string;
  watch?: boolean;
}) {
  const { dict: { uxOpt: u } } = useI18n();
  return (
    <Link href={href} className="ux-cockpit__stat" prefetch={false}>
      <dl className="flex flex-col gap-1">
        <dt>{label}</dt>
        <dd className="num">
          {value}
          {unit ? <small>{unit}</small> : null}
        </dd>
      </dl>
      {watch != null && (
        <span className={watch ? "ux-chip is-watch" : "ux-chip is-safe"}>
          {watch ? u.stateWatch : u.stateSafe}
        </span>
      )}
    </Link>
  );
}

/** 我的 PT 驾驶舱：按首页排版显示个人健康概览和常用操作。
 *  纯展示组件：数据全部由调用方（HomeSections 已有的 props）注入，不取数。
 *  SSR 安全——无 window/localStorage 直读，时间口径也不在这里取。 */
export function HomeCockpit({
  me,
  home,
  threshold,
  currency,
  brand,
  attendanceEnabled = true,
  checkin,
  checkinBusy,
  checkinMsg,
  onOpenCalendar,
  onReopenOnboarding,
}: {
  me: CockpitMe | null;
  home: HomeData;
  threshold?: number | null;
  currency: string;
  brand: string;
  attendanceEnabled?: boolean;
  checkin: () => Promise<void>;
  checkinBusy: boolean;
  checkinMsg: string | null;
  onOpenCalendar: () => void;
  onReopenOnboarding: () => void;
}) {
  const { dict } = useI18n();
  const u = dict.uxOpt;
  // 未登录/概览取不到时整块不渲染（新手引导同样只在 me 非空时出现）
  if (!me) return null;

  const att = attendanceEnabled ? attOf(home) : null;
  const reward = att && todayReward(att);
  const ratio = ratioWatch(me, threshold);

  return (
    <section className="ux-cockpit" aria-labelledby="ux-cockpit-title">
      <header className="ux-cockpit__head">
        <div>
          <p className="ux-cockpit__hi">
            {fmt(u.greeting, { name: me.username || brand })}
          </p>
          <h2 id="ux-cockpit-title" className="ux-cockpit__title">
            {u.cockpitTitle}
          </h2>
          <p className="ux-cockpit__sub">{u.cockpitHealth}</p>
        </div>
        <Link
          href="/help#survival"
          className="ux-cockpit__rulelink"
          data-ux-event="guide_open"
          data-ux-label="cockpit-rule"
        >
          {u.guideRuleLink}
        </Link>
        <button
          type="button"
          id="ux-onboard-trigger"
          className="ux-cockpit__guide"
          data-ux-event="guide_open"
          data-ux-label="cockpit"
          onClick={onReopenOnboarding}
        >
          {u.onboardingTitle}
        </button>
      </header>

      <div className="ux-cockpit__stats">
        <Stat
          href="/account-health"
          label={u.statRatio}
          value={ratio?.value ?? me.ratio}
          watch={ratio?.low}
        />
        <Stat
          href="/myhr"
          label={u.statHr}
          value={me.hr != null ? String(me.hr) : "—"}
          watch={me.hr != null ? me.hr > 0 : undefined}
        />
        <Stat
          href="/my/torrentlist"
          label={u.statSeeding}
          value={me.seeding != null ? String(me.seeding) : "—"}
        />
        <Stat
          href="/me/sparks"
          label={dict.myspark.balance}
          value={me.spark}
          unit={currency}
        />
      </div>

      {att ? (
        <p className="ux-cockpit__att">
          {u.streak.replace("{n}", String(att.streak))}
          {reward
            ? " · " + fmtCur(u.checkinReward, { n: reward }, currency)
            : ""}
        </p>
      ) : null}
      {att && checkinMsg ? (
        <p className="ux-cockpit__msg" role="status">
          {checkinMsg}
        </p>
      ) : null}

      <div className="ux-cockpit__actions">
        <Link href="/torrents" className="ux-btn ux-btn--primary">
          {u.actionSearch}
        </Link>
        <Link
          href="/upload"
          className="ux-btn ux-btn--ghost"
          data-ux-event="publish_start"
          data-ux-label="cockpit"
        >
          {u.actionPublish}
        </Link>
        {att ? (
          att.checked_today ? (
            <button
              type="button"
              className="ux-btn ux-btn--done"
              onClick={onOpenCalendar}
              aria-haspopup="dialog"
            >
              {u.checkinDone} · {u.viewCalendar}
            </button>
          ) : (
            <button
              type="button"
              className="ux-btn ux-btn--checkin"
              data-ux-event="checkin"
              data-ux-label="cockpit"
              onClick={checkin}
              disabled={checkinBusy}
            >
              {checkinBusy ? dict.my.checkinBusy : u.actionCheckin}
              {reward ? (
                <i className="ux-btn__gain">+{reward}</i>
              ) : null}
            </button>
          )
        ) : null}
      </div>
    </section>
  );
}
