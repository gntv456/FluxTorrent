"use client";

import { Icon } from "@/components/icons";
import type { Home2T, HomeData } from "@/components/home-data";
import { useI18n } from "@/i18n/client";
import { attOf, todayReward } from "./home-attendance-shared";

/** 手机端首屏签到条（79px 一条）：签到主动作 + 连签概况 + 下一档里程碑。
 *  整月日历与补签都收进抽屉（AttendanceSheet），首屏不再常驻 490px。 */
export function AttendanceStrip({
  home,
  t,
  checkin,
  checkinBusy,
  onOpenCalendar,
  variant = "mobile",
  calendarLabel,
}: {
  home: HomeData;
  t: Home2T;
  checkin: () => Promise<void>;
  checkinBusy: boolean;
  onOpenCalendar: () => void;
  /** desktop = 首页排版板块里的紧凑带（桌面显示）；mobile = 首屏带（md:hidden） */
  variant?: "mobile" | "desktop";
  calendarLabel?: string;
}) {
  const { dict, currency } = useI18n();
  const att = attOf(home);
  if (!att) return null;
  // 连签不会清零，奖励却按最大档循环。例：第 483 天的下一档是 490 天。
  const ms = (home.attendance_milestones ?? [])
    .filter((m) => m.day > 0 && m.value > 0)
    .sort((a, b) => a.day - b.day);
  const cycle = ms.at(-1)?.day;
  const pos = cycle ? att.streak % cycle : 0;
  const next = ms.find((m) => m.day > pos);
  const from = ms.filter((m) => m.day <= pos).at(-1)?.day ?? 0;
  const span = next ? next.day - from : 1;
  const pct = ((pos - from) / span) * 100;
  const gain = todayReward(att);
  return (
    <div
      className={
        variant === "desktop"
          ? "mhome-strip ux-strip--desktop"
          : "mhome-strip md:hidden"
      }
    >
      <span className="mhome-strip__ico" aria-hidden="true">
        <Icon name="clock" size={19} />
      </span>
      <button
        type="button"
        className="mhome-strip__txt"
        aria-haspopup="dialog"
        onClick={onOpenCalendar}
      >
        <span className="sr-only">{t.calendar}</span>
        <b>{t.attendanceTitle}</b>
        <i>
          <span>{att.checked_today ? t.attended : t.mhomeUnchecked}</span>
          <span>{t.streak} {att.streak} {t.days}</span>
          <span>{t.totalShort} {att.total_days} {t.days}</span>
        </i>
        {next ? (
          <span className="mhome-strip__ms">
            <u>
              <i style={{ width: `${pct}%` }} />
            </u>
            <em>
              {t.rulesNextBadge.replace(
                "{day}", String(att.streak - pos + next.day),
              )}{" "}
              <b>
                +{next.value} {currency}
              </b>
            </em>
          </span>
        ) : null}
      </button>
      {att.checked_today && variant === "mobile" ? (
        <button
          type="button"
          className="mhome-strip__btn is-done"
          aria-haspopup="dialog"
          onClick={onOpenCalendar}
        >
          {calendarLabel ?? t.calendar}
        </button>
      ) : att.checked_today ? (
        <span className="mhome-strip__btn is-done">{t.attended}</span>
      ) : (
        <button
          type="button"
          className="mhome-strip__btn"
          onClick={checkin}
          disabled={checkinBusy}
        >
          {checkinBusy ? dict.my.checkinBusy : t.checkinNow}
          {gain && !checkinBusy ? (
            <i className="mhome-strip__gain">+{gain}</i>
          ) : null}
        </button>
      )}
      {variant === "desktop" && calendarLabel ? (
        <button
          type="button"
          className="ux-strip__cal"
          aria-haspopup="dialog"
          onClick={onOpenCalendar}
        >
          {calendarLabel}
        </button>
      ) : null}
    </div>
  );
}
