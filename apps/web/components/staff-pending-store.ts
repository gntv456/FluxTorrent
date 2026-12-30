"use client";

import { useEffect, useState } from "react";

/**
 * 员工待办数的站内广播（IA v2.7，2026-12-30）。
 *
 * 数据源是 /me/messages/stream 的 SSE 帧 `{"count":n,"staff":m}`——同一条
 * 连接既推私信未读也推员工待办，所以这里不再开第二条 EventSource：
 * useMenuUnread 收到帧时顺带 setStaffPending(m)，顶栏常驻指示器
 * StaffDutyBadge 通过 useStaffPending() 订阅。首帧（连上即推）到达前为
 * undefined = 「还不知道」，指示器此时不渲染（不闪 0 也不闪数字）。
 *
 * 员工身份由后端判：无 staff.message 权限的会话 staff 恒 0，普通用户永远
 * 看不到指示器。
 */

type Listener = (n: number | undefined) => void;

let current: number | undefined;
const listeners = new Set<Listener>();

/** SSE 帧到达时调用（useMenuUnread 内部） */
export function setStaffPending(n: number | undefined) {
  if (n === current) return;
  current = n;
  for (const l of listeners) l(n);
}

export function getStaffPending(): number | undefined {
  return current;
}

/** 测试用：重置模块级状态 */
export function __resetStaffPendingForTests() {
  current = undefined;
  listeners.clear();
}

/** 订阅员工待办数；返回 undefined = 尚无数据，>0 = 有待办，0 = 无 */
export function useStaffPending(): number | undefined {
  const [n, setN] = useState<number | undefined>(current);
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
