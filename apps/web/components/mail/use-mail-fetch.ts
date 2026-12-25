"use client";

/**
 * 按需拉取（2026-12-23 信箱重设计）：追问时间线 / 会话消息。
 * 都按 id 变化重拉；null = 加载中，失败带 error 让窗格能重试（不再伪装空表）。
 */

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import type { NoteRow, ThreadMsg } from "./types";

/** 后端分页上限：会员 /messages/with 最大 200，员工 /messages/staff 夹到 100。 */
export const THREAD_PAGE_MEMBER = 200;
export const THREAD_PAGE_STAFF = 100;
/** 极大会话的请求/内存闸：正常会话应全部取齐，超出时界面按 thread.n 提示截断。 */
export const THREAD_MAX_PAGES = 25;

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
  const key = ticketId === null ? null : `${staff}:${ticketId}:${refreshKey}`;
  const [loaded, setLoaded] = useState<
    (Fetched<NoteRow> & { key: string }) | null
  >(null);
  useEffect(() => {
    setLoaded(null);
    if (ticketId === null || key === null) return;
    let alive = true;
    const base = staff
      ? "/api/v1/staffmessages/notes"
      : "/api/v1/me/staffmessages/notes";
    api
      .get<NoteRow[]>(`${base}?id=${ticketId}`)
      .then((r) => alive && setLoaded({ key, rows: r, error: false }))
      .catch(() => alive && setLoaded({ key, rows: [], error: true }));
    return () => {
      alive = false;
    };
  }, [ticketId, staff, refreshKey, key]);
  return loaded?.key === key ? loaded : LOADING;
}

/** 循环 offset 取全会话；按实际返回数推进（员工每页被后端夹到 100），
 *  去重后一次性交给受控的按 key 状态缓存，避免逐页 setState 触发重拉。 */
export async function fetchThreadPages(
  otherId: number,
  staff: boolean,
  alive: () => boolean = () => true,
): Promise<ThreadMsg[]> {
  const limit = staff ? THREAD_PAGE_STAFF : THREAD_PAGE_MEMBER;
  const base = staff ? "/api/v1/messages/staff" : "/api/v1/messages/with";
  const param = staff ? "with" : "other";
  const rows: ThreadMsg[] = [];
  const seen = new Set<number>();
  let offset = 0;
  for (let page = 0; page < THREAD_MAX_PAGES; page += 1) {
    if (!alive()) return [];
    const got = await api.get<ThreadMsg[]>(
      `${base}?${param}=${otherId}&limit=${limit}&offset=${offset}`,
    );
    if (!alive()) return [];
    let added = 0;
    for (const m of got) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      rows.push(m);
      added += 1;
    }
    offset += got.length;
    if (got.length === 0 || got.length < limit) break;
    // 旧后端忽略 offset：整页全是已见 id，立即停，不能按页数空转。
    if (added === 0) break;
  }
  return rows;
}

/** 与某人的往来消息（展开一个会话；全量分页合并）。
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
    void fetchThreadPages(otherId, staff, () => alive).then((r) => {
      if (alive) setLoaded({ key, rows: r, error: false });
    }).catch(() => {
      if (alive) setLoaded({ key, rows: [], error: true });
    });
    return () => {
      alive = false;
    };
  }, [otherId, key, staff]);
  // 切换会话时，旧消息不能出现在新会话里或被新会话标记已读。
  return loaded?.key === key ? loaded : LOADING;
}
