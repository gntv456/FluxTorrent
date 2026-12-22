import { getPreserve } from "@/lib/data";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import Link from "next/link";
import { getDict } from "@/i18n/server";
import {
  getSiteProfile,
  getTorrentDicts,
  catPath,
  colorMap,
} from "@/lib/site-profile";
import { fmt } from "@/i18n/config";
import type {
  TorrentsSP,
  TorrentView,
} from "@/app/(main)/torrents/_parts/torrents-utils";
import { parseView } from "@/app/(main)/torrents/_parts/torrents-utils";
import { TorrentListViews } from "../torrents/_parts/llv";
import { TorrentsColSettings } from "../torrents/_parts/tcs";
import {
  LibraryViewSwitch,
  LibraryPager,
  libraryPageSize,
} from "@/app/(main)/torrents/_parts/library-page-shell";
import { SeedStatsCard } from "@/components/seed-stats-card";
import { requireModule } from "@/components/module-gate";

export const dynamic = "force-dynamic";

/** 保种区（参考站 requireseed.php 复刻）：
 *  Hero（内嵌统计一行）→ 工具抽屉（筛选+RSS+复活引导）→ 保种统计卡
 *  （权限折叠）→ 资源库同款列表（视图切换药丸 + 批量勾选表格/卡片/海报墙
 *  + 翻页 + 列设置，与 /torrents 零差异；2026-11-29 站长口径：筛选与
 *  统计两板块上移到种子列表之前）。 */
type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function PreservePage({
  searchParams,
}: {
  searchParams: SP;
}) {
  const spRaw = await searchParams;
  // 归一化为 TorrentsSP（资源库同款参数集：search/sort/view/limit/p/筛选）
  const sp: TorrentsSP = Object.fromEntries(
    Object.entries(spRaw).map(([k, v]) => [
      k,
      Array.isArray(v) ? v.join(",") : v,
    ]),
  );
  // 旧筛选参数别名映射（scope/status/category/keyword → 资源库同款键，
  // 后端 /preserve 接口仍按旧键解析，仅前端表单统一叫法）
  const pick = (k: string): string | undefined => {
    const v = spRaw[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s && s !== "all" && s !== "current" ? s : undefined;
  };
  const [gate, dictPack, torrentDicts, profile, dataOrErr] = await Promise.all([
    requireModule("preserve"),
    getDict(),
    getTorrentDicts(),
    getSiteProfile().catch(() => null),
    getPreserve({
      scope: pick("scope"),
      status: pick("status"),
      category: pick("category"),
      keyword: pick("keyword"),
      sort: sp.sort,
      page: sp.p,
      limit: sp.limit,
    }).then(
      (v) => v,
      (e: unknown) => e,
    ),
  ]);
  if (gate) return gate;
  const { dict } = dictPack;
  const cats = torrentDicts.categories;
  const view: TorrentView = parseView(sp.view);
  const pageSize = libraryPageSize(sp);
  const catIcons = Object.fromEntries(
    (profile?.categories ?? [])
      .filter((c) => c.icon_key)
      .map((c) => [c.id, c.icon_key]),
  ) as Record<number, string>;
  const catColors = colorMap(profile?.categories ?? []);
  const rawVal = (k: string, dflt: string): string => {
    const v = spRaw[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s ?? dflt;
  };
  const filtered = Boolean(
    pick("scope") ?? pick("status") ?? pick("category") ?? pick("keyword"),
  );
  const isErr =
    dataOrErr instanceof Error ||
    !(dataOrErr as { items?: unknown } | null)?.items;
  if (isErr) {
    return (
      <ErrorPanel
        error={normalizeError(dataOrErr)}
        retryHref="/preserve"
      />
    );
  }
  const data = dataOrErr as Awaited<ReturnType<typeof getPreserve>>;
  const { items, stats, total } = data;
  const statCells: [string, number][] = [
    [dict.preserve.stPreserving, stats.preserving],
    [dict.preserve.stContinued, stats.continued],
    [dict.preserve.stOfficial, stats.official],
    [dict.preserve.stGeneral, stats.general],
    [dict.preserve.stTodayIn, stats.today_in],
    [dict.preserve.stTodayOut, stats.today_out],
  ];
  // 列设置基线（站点级隐藏列 + 用户级覆盖——与资源库同源合并）
  const hiddenCols = new Set([
    ...(profile?.view_hidden?.columns ?? []),
  ]);
  return (
    <div className="preserve-page">
      {/* Hero + 内嵌统计一行 */}
      <section className="brand-utility-hero preserve-hero">
        <span className="preserve-hero__mark" aria-hidden="true">
          🌱
        </span>
        <span className="preserve-hero__copy">
          <small>KEEP SHARING · KEEP GROWING</small>
          <h1 className="preserve-hero__title">{dict.preserve.title}</h1>
          <span>{dict.preserve.subtitle}</span>
          <small className="preserve-hero__rule">{dict.preserve.rule}</small>
        </span>
        <span className="preserve-hero__stats">
          {statCells.map(([label, n]) => (
            <span key={label} className="preserve-hero__stat">
              <strong className="num">{n.toLocaleString()}</strong>
              <small>{label}</small>
            </span>
          ))}
        </span>
      </section>

      {/* 工具抽屉：筛选 + RSS + 复活引导 */}
      <details
        className="brand-panel preserve-tools"
        open={filtered || undefined}
      >
        <summary>{dict.preserve.filterTitle}</summary>
        <div className="preserve-tools__body">
          <form className="preserve-filter" action="/preserve" method="get">
            <label>
              <span>{dict.preserve.scope}</span>
              <select name="scope" defaultValue={rawVal("scope", "all")}>
                <option value="all">{dict.preserve.scopeAll}</option>
                <option value="official">{dict.preserve.stOfficial}</option>
                <option value="general">{dict.preserve.stGeneral}</option>
              </select>
            </label>
            <label>
              <span>{dict.preserve.status}</span>
              <select name="status" defaultValue={rawVal("status", "current")}>
                <option value="current">
                  {dict.preserve.statusCurrent}
                </option>
                <option value="active">{dict.preserve.stPreserving}</option>
                <option value="grace">{dict.preserve.stContinued}</option>
                <option value="expired">{dict.preserve.statusExpired}</option>
              </select>
            </label>
            <label>
              <span>{dict.preserve.category}</span>
              <select name="category" defaultValue={rawVal("category", "0")}>
                <option value="0">{dict.preserve.categoryAll}</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {catPath(cats, c)}
                  </option>
                ))}
              </select>
            </label>
            <label className="preserve-filter__keyword">
              <span>{dict.preserve.keyword}</span>
              <input
                type="search"
                name="keyword"
                defaultValue={rawVal("keyword", "")}
                maxLength={100}
                placeholder={dict.preserve.keywordPh}
                autoComplete="off"
              />
            </label>
            <div className="preserve-filter__actions">
              <button className="brand-button" type="submit">
                {dict.requests.search}
              </button>
              <a className="preserve-filter__reset" href="/preserve">
                {dict.preserve.reset}
              </a>
            </div>
          </form>
          <p className="preserve-tools__rss">
            <strong>{dict.preserve.rssTitle}</strong>
            {dict.preserve.rssNote}{" "}
            <Link
              href="/getrss?preserve=1"
              className="text-link hover:underline"
            >
              📡 {dict.preserve.rssTitle}
            </Link>
          </p>
          <p className="text-sm text-muted">
            <Link href="/resurrections" className="text-link hover:underline">
              {dict.preserve.resurrectionHint}
            </Link>
          </p>
        </div>
      </details>

      {/* 保种统计：持 seed.stats.view 权限者可见 */}
      <SeedStatsCard />

      {/* 资源库同款列表：视图切换 + 总数 + 列设置 + 三视图 + 翻页 */}
      <section className="brand-panel preserve-list-card">
        <div className="preserve-list-card__heading">
          <h2>{dict.preserve.listTitle}</h2>
          <span>
            {data.bonus_per_day
              ? `${dict.preserve.bonusPerDay.replace(
                  "{n}",
                  String(data.bonus_per_day),
                )} · `
              : ""}
            {fmt(dict.preserve.totalResults, { n: total.toLocaleString() })}
          </span>
        </div>
        <div
          className="flex flex-wrap items-center
                     justify-between gap-2 px-4 pb-2"
        >
          <span className="num text-xs text-sub">
            {fmt(dict.torrents.total, { n: total })}
          </span>
          <div className="flex items-center gap-3">
            {view === "table" && (
              <TorrentsColSettings
                initialHidden={[]}
                siteHidden={[...hiddenCols]}
              />
            )}
            <LibraryViewSwitch
              dict={dict}
              basePath="/preserve"
              sp={sp}
              view={view}
              pageSize={pageSize}
            />
          </div>
        </div>
        {items.length === 0 ? (
          <p className="py-10 text-center text-sub">{dict.preserve.empty}</p>
        ) : (
          <TorrentListViews
            view={view}
            items={items as never}
            dict={dict}
            sp={sp}
            withParam={(s, k, v) => {
              const qs = new URLSearchParams();
              for (const [kk, vv] of Object.entries(s)) {
                if (vv !== undefined && vv !== "" && kk !== k)
                  qs.set(kk, vv);
              }
              if (v !== undefined && v !== "") qs.set(k, v);
              const str = qs.toString();
              return str ? `/preserve?${str}` : "/preserve";
            }}
            toggleSort={(cur, key) =>
              cur === key
                ? `${key}_asc`
                : cur === `${key}_asc`
                  ? undefined
                  : key
            }
            catIcons={catIcons}
            colors={catColors}
            hiddenCols={hiddenCols}
          />
        )}
        <LibraryPager
          dict={dict}
          basePath="/preserve"
          sp={sp}
          total={total}
          pageSize={pageSize}
        />
      </section>

</div>
  );
}
