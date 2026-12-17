"use client";

import { Icon } from "@/components/icons";
import type { Home2T, HomeData } from "@/components/home-data";
import { attOf } from "@/components/attendance/home-attendance-shared";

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
  const att = attOf(home);
  if (!att) return null;
  const ms = home.attendance_milestones ?? [];
  const next = ms.find((m) => m.day > att.streak);
  const prevMilestone = [...ms].reverse().find((m) => m.day <= att.streak);
  const from = prevMilestone?.day ?? 0;
  const span = next ? next.day - from : 1;
  const pct = next
    ? Math.max(0, Math.min(100, ((att.streak - from) / span) * 100))
    : 0;
  // 利益前置（2026-11-15）：未签时按钮标「今日可得 +N」（attendance_first）；
  // 已签是 is-done 态不标——按钮上的数字必须是「点了能拿到」的
  const firstReward = att.checked_today ? null : (att.first_reward ?? null);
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
        onClick={onOpenCalendar}
      >
        <b>{t.attendanceTitle}</b>
        <i>
          {att.checked_today ? t.attended : t.mhomeUnchecked}
          {" · "}
          {t.streak} {att.streak} {t.days}
          {" · "}
          {t.totalShort} {att.total_days} {t.days}
        </i>
        {next ? (
          <span className="mhome-strip__ms">
            <u>
              <i style={{ width: `${pct}%` }} />
            </u>
            <em>
              {t.milestoneNext.replace("{day}", String(next.day))}{" "}
              <b>
                +{next.value} {t.sparkShort}
              </b>
            </em>
          </span>
        ) : null}
      </button>
      {att.checked_today ? (
        <span className="mhome-strip__btn is-done">{t.attended}</span>
      ) : (
        <button
          type="button"
          className="mhome-strip__btn"
          onClick={checkin}
          disabled={checkinBusy}
        >
          {t.checkinNow}
          {/* 利益前置（2026-11-15）：首签奖励直接标在按钮上，
              /attendance rules.first（未签=今日可得）；已签不标 */}
          {firstReward ? (
            <i className="mhome-strip__gain">+{firstReward}</i>
          ) : null}
        </button>
      )}
      {variant === "desktop" && calendarLabel ? (
        <button
          type="button"
          className="ux-strip__cal"
          onClick={onOpenCalendar}
        >
          {calendarLabel}
        </button>
      ) : null}
    </div>
  );
}
