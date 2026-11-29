/**
 * 保种区/拯救区共用「资源库同款」列表壳（2026-11-29 站长口径：
 * 两页与 /torrents 完全同款——视图切换药丸、批量勾选表格、翻页、
 * 列设置全部走资源库原装件，零自制样式）。
 *
 * 本壳只做三件事：
 * 1. withParam / toggleSort 的本地化版本（链接落在本页路径而非 /torrents）；
 * 2. 视图切换行（TorrentsViewSwitch，关编排轴——两页无作品聚合端点）；
 * 3. OFFSET 翻页（资源库 0468 同款原生 GET 表单）。
 * 列表本体由调用方给 items 后直接调 TorrentListViews。
 */

import type { Dict } from "@/i18n/zh-CN";
import { fmt } from "@/i18n/config";
import {
  PAGE_SIZES,
  parsePageSize,
  toggleSort,
  withoutCursor,
  type TorrentsSP,
  type TorrentView,
} from "@/app/(main)/torrents/_parts/torrents-utils";
import { TorrentsViewSwitch } from "./torrents-view-switch";

/** 翻页按钮样式（资源库 0170 同款） */
const PILL_CLS =
  "flex min-h-[44px] items-center rounded-full" +
  " border border-line bg-[var(--surface-card)] px-6 text-sm text-brand";

/** 本页版 withParam：与资源库同逻辑，链接落在 basePath */
export function withParamOn(
  basePath: string,
  sp: TorrentsSP,
  key: string,
  value: string | undefined,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v !== undefined && v !== "" && k !== key) qs.set(k, v);
  }
  if (value !== undefined && value !== "") qs.set(key, value);
  const s = qs.toString();
  return s ? `${basePath}?${s}` : basePath;
}

export { toggleSort };

/** 视图切换行：关编排轴与官种轴（保种区/拯救区各用自己的 scope 体系） */
export function LibraryViewSwitch({
  dict,
  basePath,
  sp,
  view,
  pageSize,
}: {
  dict: Dict;
  basePath: string;
  sp: TorrentsSP;
  view: TorrentView;
  pageSize: number;
}) {
  const withParam = (s: TorrentsSP, k: string, v: string | undefined) =>
    withParamOn(basePath, s, k, v);
  return (
    <TorrentsViewSwitch
      dict={dict}
      sp={sp}
      view={view}
      grouped={false}
      pageSize={pageSize}
      withParam={withParam}
      allowGroup={false}
      allowOfficial={false}
    />
  );
}

/** OFFSET 翻页（资源库 0468 同款：原生 GET 表单，RSC 零 JS） */
export function LibraryPager({
  dict,
  basePath,
  sp,
  total,
  pageSize,
}: {
  dict: Dict;
  basePath: string;
  sp: TorrentsSP;
  total: number;
  pageSize: number;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageNo = Math.min(
    Math.max(1, Number(sp.p ?? "1") || 1),
    totalPages,
  );
  const base = withoutCursor(sp);
  const href = (p: string) => withParamOn(basePath, base, "p", p);
  if (total <= 0) return null;
  return (
    <nav
      className="flex flex-wrap items-center justify-center gap-3 py-1"
    >
      {pageNo > 1 ? (
        <a href={href(String(pageNo - 1))} className={PILL_CLS}>
          {dict.common.prevPage}
        </a>
      ) : null}
      <span className="text-sm text-sub">
        {fmt(dict.common.pageOf, { a: pageNo, b: totalPages })}
        {" · "}
        {fmt(dict.common.totalItems, { n: total })}
      </span>
      {pageNo < totalPages ? (
        <a href={href(String(pageNo + 1))} className={PILL_CLS}>
          {dict.common.nextPage}
        </a>
      ) : null}
      {totalPages > 1 && (
        <form
          action={basePath}
          method="get"
          className="flex items-center gap-2"
        >
          {Object.entries(base).map(([k, v]) =>
            v === undefined || k === "p" ? null : (
              <input key={k} type="hidden" name={k} value={v} />
            ),
          )}
          <input
            type="number"
            name="p"
            min={1}
            max={totalPages}
            defaultValue={pageNo}
            aria-label={dict.common.pageOf
              .replace("{a}", String(pageNo))
              .replace("{b}", String(totalPages))}
            className="w-20 rounded-md border border-line
                       bg-[var(--surface-card)] px-2 py-1 text-sm"
          />
          <button
            type="submit"
            className="rounded-md border border-line px-3 py-1 text-sm
                       text-brand hover:bg-brand-soft"
          >
            {dict.requests.search}
          </button>
        </form>
      )}
    </nav>
  );
}

/** 每页条数解析：URL limit → 缺省 50（保种区/拯救区服务端 per=50；
 *  20/100 也放行——切 limit 时视图切换条会发出，后端后续按 limit 解析即接上） */
export function libraryPageSize(sp: TorrentsSP): number {
  const n = parsePageSize(sp.limit);
  return n;
}

export { PAGE_SIZES };
