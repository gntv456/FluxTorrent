import { getPreserve } from "@/lib/data";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import Link from "next/link";
import { redirect } from "next/navigation";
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
  toggleSort,
  withParamOn,
} from "@/app/(main)/torrents/_parts/library-page-shell";
import { SeedStatsCard } from "@/components/seed-stats-card";
import { requireModule } from "@/components/module-gate";
import { PreserveRssPanel } from "@/components/preserve-rss-panel";

export const dynamic = "force-dynamic";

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
  const value = (k: string): string | undefined => {
    const v = spRaw[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const filters = {
    scope: value("scope") === "all" ? undefined : value("scope"),
    status: value("status") === "current" ? undefined : value("status"),
    category: value("category") === "0" ? undefined : value("category"),
    keyword: value("keyword"),
  };
  const prefs = { view: sp.view, limit: sp.limit, sort: sp.sort };
  const filtered = Object.values(filters).some(Boolean);
  const [gate, dictPack, torrentDicts, profile, dataOrErr] = await Promise.all([
    requireModule("preserve"),
    getDict(),
    getTorrentDicts(),
    getSiteProfile().catch(() => null),
    getPreserve({
      ...filters,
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
  const isErr =
    dataOrErr instanceof Error ||
    !(dataOrErr as { items?: unknown } | null)?.items;
  if (isErr) {
    return (
      <div className="preserve-page">
        <PreserveRssPanel />
        <ErrorPanel
          error={normalizeError(dataOrErr)}
          retryHref={withParamOn("/preserve", sp, "p", sp.p)}
        />
      </div>
    );
  }
  const data = dataOrErr as Awaited<ReturnType<typeof getPreserve>>;
  const { items, stats, total } = data;
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (data.page > last) {
    const p = last > 1 ? String(last) : undefined;
    redirect(withParamOn("/preserve", sp, "p", p));
  }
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

      <PreserveRssPanel />
      {profile?.modules?.resurrections !== false && (
        <Link href="/resurrections" className="text-link text-sm self-start">
          {dict.preserve.resurrectionHint}
        </Link>
      )}

      <details
        className="brand-panel preserve-tools"
        open={filtered || undefined}
      >
        <summary>{dict.preserve.filterTitle}</summary>
        <div className="preserve-tools__body">
          <form className="preserve-filter" action="/preserve" method="get">
            {Object.entries(prefs).map(([name, v]) => v && (
              <input key={name} type="hidden" name={name} value={v} />
            ))}
            <label>
              <span>{dict.preserve.scope}</span>
              <select name="scope" defaultValue={filters.scope ?? "all"}>
                <option value="all">{dict.preserve.scopeAll}</option>
                <option value="official">{dict.preserve.stOfficial}</option>
                <option value="general">{dict.preserve.stGeneral}</option>
              </select>
            </label>
            <label>
              <span>{dict.preserve.status}</span>
              <select name="status" defaultValue={filters.status ?? "current"}>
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
              <select name="category" defaultValue={filters.category ?? "0"}>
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
                defaultValue={filters.keyword ?? ""}
                maxLength={100}
                placeholder={dict.preserve.keywordPh}
                autoComplete="off"
              />
            </label>
            <div className="preserve-filter__actions">
              <button className="brand-button" type="submit">
                {dict.requests.search}
              </button>
              <a
                className="preserve-filter__reset"
                href={withParamOn("/preserve", prefs, "p", undefined)}
              >
                {dict.preserve.reset}
              </a>
            </div>
          </form>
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
          className="flex flex-wrap items-center justify-end gap-2 px-4 pb-2"
        >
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
            withParam={(s, k, v) => withParamOn("/preserve", s, k, v)}
            toggleSort={toggleSort}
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
