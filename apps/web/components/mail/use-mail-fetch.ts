"use client";

/**
 * 按需拉取（2026-12-23 信箱重设计）：追问时间线 / 会话消息。
 * 都按 id 变化重拉；null = 加载中，失败带 error 让窗格能重试（不再伪装空表）。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import type { NoteRow, ThreadMsg } from "./types";

export interface Fetched<T> {
  rows: T[] | null;
  error: boolean;
}

const LOADING: Fetched<never> = { rows: null, error: false };

/** 一张工单的追问（会员 /me/…，员工 /staffmessages/…） */
export function useTicketNotes(
  ticketId: number | null,
  staff: boolean,
  refreshKey: number,
): Fetched<NoteRow> {
  const [state, setState] = useState<Fetched<NoteRow>>(LOADING);
  useEffect(() => {
    setState(LOADING);
    if (ticketId === null) return;
    let alive = true;
    const base = staff
      ? "/api/v1/staffmessages/notes"
      : "/api/v1/me/staffmessages/notes";
    api
      .get<NoteRow[]>(`${base}?id=${ticketId}`)
      .then((r) => alive && setState({ rows: r, error: false }))
      .catch(() => alive && setState({ rows: [], error: true }));
    return () => {
      alive = false;
    };
  }, [ticketId, staff, refreshKey]);
  return state;
}

/** 与某人的往来消息（展开一个会话）。
 *  staff=true ⇒ 管理组回信（`/messages/staff?with=`）；否则会员私信
 *  （`/messages/with?other=`，IA v2.5）。 */
export function useThread(
  otherId: number | null,
  refreshKey: number,
  staff: boolean,
): Fetched<ThreadMsg> {
  const key = otherId === null ? null : `${staff}:${otherId}:${refreshKey}`;
  const [loaded, setLoaded] = useState<
    (Fetched<ThreadMsg> & { key: string }) | null
  >(null);
  useEffect(() => {
    setLoaded(null);
    if (otherId === null || key === null) return;
    let alive = true;
    const path = staff
      ? `/api/v1/messages/staff?with=${otherId}&limit=200`
      : `/api/v1/messages/with?other=${otherId}&limit=200`;
    api
      .get<ThreadMsg[]>(path)
      .then((r) => alive && setLoaded({ key, rows: r, error: false }))
      .catch(() => alive && setLoaded({ key, rows: [], error: true }));
    return () => {
      alive = false;
    };
  }, [otherId, key, staff]);
  // 切换会话时，旧消息不能出现在新会话里或被新会话标记已读。
  return loaded?.key === key ? loaded : LOADING;
}
