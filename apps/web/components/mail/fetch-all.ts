/**
 * 信箱列表全量翻页（2026-12-24 审查）：会话接口、单封收件箱都只给一页。
 * 原先前端拿 limit=100 的第一页就当全部：root 有 220 个会话，通知最多 369 条。
 * 两处都从 offset=0 顺序翻页到 hasMore=false，最多 50 页（5000 行）防失控；
 * 没翻完时超出上限的部分仍是显式边界，不拿假 total 充数。
 */

import { api, pagedGet } from "@/lib/api-client";
import type { PmRow, StaffRow, ThreadRow } from "./types";

/** 与服务端 THREADS_MAX / 单封收件箱 limit 缺省一致 */
export const MAIL_PAGE = 100;
export const MAX_PAGES = 50;

/** /messages/threads 及 /messages/staff?view=threads 的全量会话。 */
export async function fetchAllThreads(
  path: string,
  params: Record<string, string> = {},
): Promise<ThreadRow[]> {
  const rows: ThreadRow[] = [];
  const seen = new Set<number>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const qs = new URLSearchParams({ limit: String(MAIL_PAGE) });
    for (const [k, v] of Object.entries(params)) qs.set(k, v);
    // 第一页不带 offset（旧 URL 不变）；翻到下一页才带。
    if (page > 0) qs.set("offset", String(page * MAIL_PAGE));
    const got = await api.get<ThreadRow[]>(`${path}?${qs.toString()}`);
    let added = 0;
    for (const row of got) {
      if (seen.has(row.other_id)) continue;
      seen.add(row.other_id);
      rows.push(row);
      added += 1;
    }
    // 短页 = 最后一页；added=0 防旧 API 忽略 offset 时原样重放 50 页。
    if (got.length < MAIL_PAGE || added === 0) break;
  }
  return rows;
}

/** /messages/inbox 单封列表（通知 / 文件夹 / 搜索）按 X-Has-More 翻完。 */
export async function fetchAllMessagePages(
  pathWithQuery: string,
): Promise<PmRow[]> {
  const rows: PmRow[] = [];
  const seen = new Set<number>();
  let scanned = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const sep = pathWithQuery.includes("?") ? "&" : "?";
    const { items, hasMore } = await pagedGet<PmRow>(
      `${pathWithQuery}${sep}offset=${scanned}`,
    );
    scanned += items.length;
    let added = 0;
    for (const row of items) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
      added += 1;
    }
    if (!hasMore || items.length === 0 || added === 0) break;
  }
  return rows;
}

/** /api/v1/staffmessages 的 page/per_page 翻页（它只回 X-Total-Count，无 hasMore）。 */
export async function fetchAllStaffPages(
  pathWithQuery: string,
): Promise<StaffRow[]> {
  const rows: StaffRow[] = [];
  const seen = new Set<number>();
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const sep = pathWithQuery.includes("?") ? "&" : "?";
    const { items, total } = await pagedGet<StaffRow>(
      `${pathWithQuery}${sep}per_page=${MAIL_PAGE}&page=${page}`,
    );
    let added = 0;
    for (const row of items) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
      added += 1;
    }
    if (items.length === 0 || added === 0) break;
    if (total !== null ? rows.length >= total : items.length < MAIL_PAGE) {
      break;
    }
  }
  return rows;
}
