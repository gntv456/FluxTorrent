import { getPreserve } from "@/lib/data";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import { redirect } from "next/navigation";
import { getDict } from "@/i18n/server";
import {
  getSiteProfile,
  getTorrentDicts,
  colorMap,
} from "@/lib/site-profile";
import { fmt } from "@/i18n/config";
import type {
  TorrentsSP,
  TorrentView,
} from "@/app/(main)/torrents/_parts/torrents-utils";
import { parseView } from "@/app/(main)/torrents/_parts/torrents-utils";
import { TorrentListViews } from "@/app/(main)/torrents/_parts/llv";
import { TorrentsColSettings } from "@/app/(main)/torrents/_parts/tcs";
import {
  LibraryViewSwitch,
  LibraryPager,
  libraryPageSize,
  toggleSort,
  withParamOn,
} from "@/app/(main)/torrents/_parts/library-page-shell";
import { PreserveFilter } from "./_parts/preserve-filter";
import { requireModule } from "@/components/module-gate";
import { PreserveRssPanel } from "@/components/preserve-rss-panel";
import { SeedStatsCard } from "@/components/seed-stats-card";
import { PreserveHero } from "@/components/preserve-hero";
import { Icon } from "@/components/icons";
import "./preserve-stage.css";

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
        <section className="preserve-banner preserve-banner--slim">
          <h1 className="preserve-banner__title">{dict.preserve.title}</h1>
          <p className="preserve-banner__sub">{dict.preserve.subtitle}</p>
        </section>
        <ErrorPanel
          error={normalizeError(dataOrErr)}
          retryHref={withParamOn("/preserve", sp, "p", sp.p)}
        />
        <PreserveRssPanel />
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
  const hiddenCols = new Set([...(profile?.view_hidden?.columns ?? [])]);
  const activeFilterLabels = [
    filters.scope &&
      (filters.scope === "official"
        ? dict.preserve.stOfficial
        : dict.preserve.stGeneral),
    filters.status &&
      ({
        active: dict.preserve.stPreserving,
        grace: dict.preserve.stContinued,
        expired: dict.preserve.statusExpired,
      }[filters.status] ??
        filters.status),
    filters.category &&
      (cats.find((c) => String(c.id) === filters.category)?.name ??
        dict.preserve.category),
    filters.keyword,
  ].filter((x): x is string => Boolean(x));
  return (
    <div className="preserve-page">
      <PreserveHero
        stats={stats}
        copy={dict.preserve}
        actions={
          <>
            <details className="preserve-rule">
              <summary>{dict.preserve.ruleLabel}</summary>
              <p>{dict.preserve.rule}</p>
            </details>
            {profile?.modules?.resurrections !== false && (
              <a
                href="/resurrections"
                className={
                  "text-link inline-flex min-h-11 items-center gap-1.5 " +
                  "text-sm"
                }
                title={dict.preserve.resurrectionHint}
              >
                <Icon name="resurrect" size={16} />
                {dict.preserve.rescueTag} · {dict.resurrect.title} →
              </a>
            )}
          </>
        }
      />

      <section
        className="preserve-resources preserve-library"
        id="preserve-resources"
        aria-labelledby="preserve-resources-title"
      >
        <header className="preserve-resources__heading">
          <div>
            <h2 id="preserve-resources-title">
              <Icon name="library" size={22} />
              {dict.preserve.listTitle}
            </h2>
            <p>
              {data.bonus_per_day && (
                <strong>
                  {dict.preserve.bonusPerDay.replace(
                    "{n}",
                    String(data.bonus_per_day),
                  )}
                </strong>
              )}
              {data.bonus_per_day && <span aria-hidden="true"> · </span>}
              <span>
                {fmt(dict.preserve.totalResults, { n: total.toLocaleString() })}
              </span>
            </p>
          </div>
          <div className="preserve-resources__tools">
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
        </header>

        {/* 订阅提示与生成/复制链接贴在列表工具区，首屏可见且不另起大卡。 */}
        <PreserveRssPanel />

        <PreserveFilter
          dict={dict}
          cats={cats}
          filters={filters}
          prefs={prefs}
          labels={activeFilterLabels}
          filtered={filtered}
        />

        {items.length === 0 ? (
          <div className="ui-empty preserve-resources__empty">
            <span className="ui-empty__icon">
              <Icon name="seed" size={30} />
            </span>
            <p className="ui-empty__title">{dict.preserve.empty}</p>
            {filtered && (
              <a
                className="ui-btn ui-btn--secondary ui-btn--sm"
                href={withParamOn("/preserve", prefs, "p", undefined)}
              >
                {dict.preserve.reset}
              </a>
            )}
          </div>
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

      {/* 仅持 seed.stats.view 权限者可见；勿因上方改版删去权限入口 */}
      <SeedStatsCard />
    </div>
  );
}
