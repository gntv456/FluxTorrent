"use client";

/**
 * 按需拉取（2026-12-23 信箱重设计）：追问时间线 / 会话消息。
 * 都按 id 变化重拉；null = 加载中，拉失败回空表（阅读窗格不因副请求挂掉）。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import type { NoteRow, ThreadMsg } from "./types";

/** 一张工单的追问（会员 /me/…，员工 /staffmessages/…） */
export function useTicketNotes(
  ticketId: number | null,
  staff: boolean,
  refreshKey: number,
) {
  const [notes, setNotes] = useState<NoteRow[] | null>(null);
  useEffect(() => {
    setNotes(null);
    if (ticketId === null) return;
    let alive = true;
    const base = staff
      ? "/api/v1/staffmessages/notes"
      : "/api/v1/me/staffmessages/notes";
    api
      .get<NoteRow[]>(`${base}?id=${ticketId}`)
      .then((r) => alive && setNotes(r))
      .catch(() => alive && setNotes([]));
    return () => {
      alive = false;
    };
  }, [ticketId, staff, refreshKey]);
  return notes;
}

/** 与某人的往来消息（展开一个会话）。
 *  staff=true ⇒ 管理组回信（`/messages/staff?with=`）；否则会员私信
 *  （`/messages/with?other=`，IA v2.5）。 */
export function useThread(
  otherId: number | null,
  refreshKey: number,
  staff: boolean,
) {
  const [msgs, setMsgs] = useState<ThreadMsg[] | null>(null);
  useEffect(() => {
    setMsgs(null);
    if (otherId === null) return;
    let alive = true;
    const path = staff
      ? `/api/v1/messages/staff?with=${otherId}&limit=200`
      : `/api/v1/messages/with?other=${otherId}&limit=200`;
    api
      .get<ThreadMsg[]>(path)
      .then((r) => alive && setMsgs(r))
      .catch(() => alive && setMsgs([]));
    return () => {
      alive = false;
    };
  }, [otherId, refreshKey, staff]);
  return msgs;
}
