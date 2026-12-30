/**
 * 签到 feature 的统一入口（2026-12-17 模块化重组，与后端
 * `apps/api/src/features/attendance/` 对齐）。
 *
 * 外部引用签到组件一律走本 barrel（`@/components/attendance`），
 * 不要深挖到具体文件——目录内怎么拆是 feature 自己的事。
 */

export { AttendanceStrip } from "./home-attendance-strip";
export { AttendanceSheet } from "./home-attendance-sheet";
export {
  applyResub, attOf, todayReward, todayStr,
} from "./home-attendance-shared";
export { AlmanacCalendar, AlmanacDetailPanel } from "./home-almanac-panel";
export { CheckinPage } from "./checkin-page";
export { UserCheckin } from "./user-checkin";
export { ResubButton } from "./home-resub-button";
