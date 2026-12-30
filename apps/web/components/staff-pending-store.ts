"use client";

import { useEffect, useState } from "react";

/**
 * 员工待办数的站内广播（IA v2.7，2026-12-30）。
 *
 * 数据源是 /me/messages/stream 的 SSE 帧 `{"count":n,"staff":m}`——同一条
 * 连接既推私信未读也推员工待办，所以这里不再开第二条 EventSource：
 * useMenuUnread 收到帧时顺带 setStaffPending(m)，顶栏常驻指示器
 * StaffDutyBadge 通过 useStaffPending() 订阅。
 *
 * 三态（2026-12-30 站长反馈「没看到红色药丸」后拆开）：
 *   undefined  首帧未到 / 还不知道      → 不渲染（不闪 0 也不闪数字）
 *   null       非员工（后端推 null）     → 不渲染（普通用户永远看不到入口）
 *   0          员工、队列空              → 低调灰图标（能确认「功能在、没待办」）
 *   >0         员工、有待办              → 红色药丸 + 数字
 * 此前后端对非员工推 0，前端分不出「不是员工」和「员工没待办」，只能一律不画——
 * 站长待办清零时看到空白，无法区分「功能没生效」与「真没待办」。
 */

type StaffPending = number | null | undefined;
type Listener = (n: StaffPending) => void;

let current: StaffPending;
const listeners = new Set<Listener>();

/** SSE 帧到达时调用（useMenuUnread 内部）；非整数帧不调用 */
export function setStaffPending(n: StaffPending) {
  if (n === current) return;
  current = n;
  for (const l of listeners) l(n);
}

export function getStaffPending(): StaffPending {
  return current;
}

/** 测试用：重置模块级状态 */
export function __resetStaffPendingForTests() {
  current = undefined;
  listeners.clear();
}

/** 订阅员工待办数；见文件头三态表 */
export function useStaffPending(): StaffPending {
  const [n, setN] = useState<StaffPending>(current);
  useEffect(() => {
    const l: Listener = (v) => setN(v);
    listeners.add(l);
    // 订阅时同步一次（模块级值可能早于本组件挂载就到了）
    setN(current);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return n;
}
