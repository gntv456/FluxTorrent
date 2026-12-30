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
 * 数据：/me/messages/stream 的 SSE 帧 staff 字段（后端只对持
 * staff.message 的会话算，普通用户恒 0），15s 一查、变化即推。
 * 渲染：undefined（首帧未到）或 0 时不渲染——平时顶栏不多东西，
 * 有待办才出现，所以它是「提醒」而不是「常驻装饰」。
 * 点击：进后台总览（有权限的分组会自动展开并带徽章）。
 */
export function StaffDutyBadge() {
  const { dict } = useI18n();
  const t = dict.usertools;
  const n = useStaffPending();
  if (!n || n <= 0) return null;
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
