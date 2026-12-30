"use client";

import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/config";
import { Icon } from "@/components/icons";
import { useStaffPending } from "./staff-pending-store";

/**
 * 顶栏常驻的员工待办指示器（IA v2.7，2026-12-30）。
 *
 * 站长反馈：待办（用户来信 / 举报 / 系统告警）只有进后台才看得到，
 * 「管理不可能天天把后台每一项点开看」。此前员工角标只在头像下拉
 * 打开时拉一次 /me/badges，不打开就永远不知道。
 *
 * 数据：/me/messages/stream 的 SSE 帧 staff 字段（15s 一查、变化即推）。
 * 三态：
 *   undefined（首帧未到）/ null（非员工）→ 不渲染，顶栏不多东西
 *   0（员工、队列空）→ 低调灰图标：能确认「功能在、此刻没待办」——
 *     第一版只在 >0 时渲染，站长待办清零后反馈「没看到红色药丸」，
 *     分不清是没生效还是真没待办（2026-12-30）
 *   >0 → 红色药丸 + 数字（>99 折 99+）
 * 点击：进后台总览（有权限的分组会自动展开并带徽章）。
 */
export function StaffDutyBadge() {
  const { dict } = useI18n();
  const t = dict.usertools;
  const n = useStaffPending();
  // undefined / null：不是员工或还不知道 → 不渲染
  if (n === undefined || n === null) return null;
  if (n <= 0) {
    return (
      <Link
        href="/admin"
        className="staffduty staffduty--idle"
        title={t.staffDutyIdle}
        data-testid="staff-duty"
        data-idle="1"
      >
        <Icon name="shield" size={16} className="staffduty__icon" />
        <span className="sr-only">{t.staffDutyIdle}</span>
      </Link>
    );
  }
  const label = fmt(t.staffDutyHint, { n });
  return (
    <Link
      href="/admin"
      className="staffduty"
      role="status"
      aria-live="polite"
      title={label}
      data-testid="staff-duty"
    >
      <Icon name="shield" size={16} className="staffduty__icon" />
      <span className="staffduty__num num" aria-label={label}>
        {n > 99 ? "99+" : n}
      </span>
      <span className="sr-only">{t.staffDuty}</span>
    </Link>
  );
}
