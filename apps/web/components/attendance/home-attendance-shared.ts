import type { HomeData } from "@/components/home-data";

/** 签到日历板块共享类型与工具（AttendanceCard / Strip / Sheet 共用）。 */

export type AttendanceShape = HomeData["attendance"];

export function attOf(home: HomeData): AttendanceShape | null {
  const a = home.attendance as AttendanceShape & { off?: boolean };
  if (!a || a.off || !Array.isArray(a.calendar)) return null;
  return a;
}

/** 站点今天（UTC+8 日界，与后端生成日历同口径）。 */
export function todayStr(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 旧接口只有首次签到基础奖励，无法反推出回访奖励、加送或封顶。 */
export function todayReward(att: AttendanceShape): number | null {
  const reward = att.today_reward;
  return !att.checked_today && reward != null && reward > 0 ? reward : null;
}

/** 补签响应仅含确认日期和卡数；连签与下一次实得由服务端重算后回查。 */
export function applyResub(
  home: HomeData,
  date: string,
  cards: number,
): HomeData {
  const att = attOf(home);
  if (!att) return home;
  const known = att.calendar.some((d) => d.date === date && d.done);
  return {
    ...home,
    attendance: {
      ...att,
      makeup_cards: cards,
      total_days: att.total_days + (known ? 0 : 1),
      today_reward: null,
      calendar: att.calendar.map((day) =>
        day.date === date && !day.done
          ? { ...day, done: true, reward: 0 }
          : day,
      ),
    },
  };
}
