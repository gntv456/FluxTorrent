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

/** 与某位管理组成员的往来消息（展开一个会话） */
export function useThread(otherId: number | null, refreshKey: number) {
  const [msgs, setMsgs] = useState<ThreadMsg[] | null>(null);
  useEffect(() => {
    setMsgs(null);
    if (otherId === null) return;
    let alive = true;
    api
      .get<ThreadMsg[]>(`/api/v1/messages/staff?with=${otherId}&limit=200`)
      .then((r) => alive && setMsgs(r))
      .catch(() => alive && setMsgs([]));
    return () => {
      alive = false;
    };
  }, [otherId, refreshKey]);
  return msgs;
}
