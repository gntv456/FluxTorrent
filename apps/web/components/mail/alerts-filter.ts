/**
 * 系统告警筛选（IA v2.1，/mail）：URL 状态、查询串与 X-Facets。
 *
 * 状态 0 待处理 / 1 已归档 / all 全部；分类只对告警面生效。
 * 服务端 /staffmessages?alerts=1 已支持 state 与 cat，本轮把它接回新信箱。
 */

import { pagedGet } from "@/lib/api-client";
import { parseFacets } from "@/lib/staffbox-view";
import type { StaffRow } from "./types";
import { MAX_PAGES, MAIL_PAGE } from "./fetch-all";

export const ALERT_STATES = ["0", "1", "all"] as const;
export type AlertStateFilter = (typeof ALERT_STATES)[number];

export const ALERT_CATS = [
  "cheat",
  "traffic",
  "infra",
  "torrent",
  "security",
  "other",
] as const;
export type AlertCat = (typeof ALERT_CATS)[number];

/** 解析告警状态；`answered` 是旧 staffbox 深链的兼容别名。
 *  缺省与非法值都回退 `0`（待处理），不退化成全部。 */
export function parseAlertState(
  raw: string | null | undefined,
): AlertStateFilter {
  return raw === "1" || raw === "all" ? raw : "0";
}

/** 解析告警分类；非法/缺省回退空串（全部）。 */
export function parseAlertCat(
  raw: string | null | undefined,
): AlertCat | "" {
  return (ALERT_CATS as readonly string[]).includes(raw ?? "")
    ? (raw as AlertCat)
    : "";
}

/** /mail 取告警列表的查询串：缺省 state=0 不写，保持地址干净。 */
export function alertListPath(
  state: AlertStateFilter,
  cat: AlertCat | "",
): string {
  const p = new URLSearchParams({ alerts: "1" });
  if (state !== "0") p.set("state", state);
  if (cat) p.set("cat", cat);
  return `/api/v1/staffmessages?${p}`;
}

export interface AlertPages {
  rows: StaffRow[];
  total: number | null;
  /** 当前状态下的各类计数（X-Facets，与 rows 同 state、只少 cat 过滤） */
  facets: Record<string, number>;
}

/** 翻完告警列表全部页；第一页的 X-Facets 给分类 chips 用。
 *  不再把 rows.length 当总数（服务端 X-Total-Count 优先）。 */
export async function fetchAllAlertPages(
  pathWithQuery: string,
): Promise<AlertPages> {
  const rows: StaffRow[] = [];
  const seen = new Set<number>();
  let total: number | null = null;
  let facets: Record<string, number> = {};
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const out: { value?: string | null } = {};
    const { items, total: pageTotal } = await pagedGet<StaffRow>(
      `${pathWithQuery}&per_page=${MAIL_PAGE}&page=${page}`,
      undefined,
      page === 1 ? out : undefined,
    );
    if (page === 1) {
      total = pageTotal;
      facets = parseFacets(out.value);
    }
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
  return { rows, total, facets };
}
