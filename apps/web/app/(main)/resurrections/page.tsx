import Link from "next/link";
import "../preserve/preserve-stage.css";
import { redirect } from "next/navigation";
import type { ResurrectionEnvelope } from "@fluxtorrent/domain-types";
import { getResurrections } from "@/lib/data";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import { getDict } from "@/i18n/server";
import { getSiteProfile, colorMap } from "@/lib/site-profile";
import { fmt } from "@/i18n/config";
import { TorrentListViews } from "../torrents/_parts/llv";
import { TorrentsColSettings } from "../torrents/_parts/tcs";
import {
  parseView,
  type TorrentsSP,
} from "../torrents/_parts/torrents-utils";
import {
  LibraryViewSwitch,
  LibraryPager,
  libraryPageSize,
  toggleSort,
  withParamOn,
} from "../torrents/_parts/library-page-shell";
import { LibraryTabs } from "../torrents/_parts/library-tabs";
import { ResClaimExtra } from "@/components/res-claim-extra";
import { renderResMineSection } from "@/components/res-mine-section";
import { requireModule } from "@/components/module-gate";

export const dynamic = "force-dynamic";
const path = "/resurrections";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ResurrectionsPage({
  searchParams,
}: {
  searchParams: SP;
}) {
  const gate = await requireModule("resurrections");
  if (gate) return gate;
  const sp: TorrentsSP = Object.fromEntries(
    Object.entries(await searchParams).map(([k, v]) => [
      k,
      Array.isArray(v) ? v[0] : v,
    ]),
  );
  const tab = sp.tab === "mine" ? "mine" : "list";
  const [{ dict }, profile] = await Promise.all([
    getDict(),
    getSiteProfile().catch(() => null),
  ]);
  const t = dict.resurrect;
  const retryHref = withParamOn(path, sp, "p", sp.p);
  const content = tab === "mine"
    ? await renderResMineSection(retryHref)
    : await renderRescueList({ sp, dict, profile });

  return (
    <div className="preserve-page">
      <header className="preserve-banner preserve-banner--rescue">
        <div className="preserve-banner__headerline">
          <h1 className="preserve-banner__title">{t.title}</h1>
          {profile?.modules.preserve !== false && (
            <Link href="/preserve" className="preserve-banner__back">
              ← {dict.preserve.title}
            </Link>
          )}
        </div>
        <p className="preserve-banner__sub">{t.listIntro}</p>
      </header>
      <section className="preserve-library preserve-rescue-library">
        <div className="preserve-rescue-library__tabs">
          <LibraryTabs
            basePath={path}
            sp={sp}
            current={tab}
            label={t.title}
            items={[
              { key: "list", label: t.title },
              { key: "mine", label: t.mine },
            ]}
          />
        </div>
        {content}
      </section>
    </div>
  );
}

async function renderRescueList({
  sp,
  dict,
  profile,
}: {
  sp: TorrentsSP;
  dict: Awaited<ReturnType<typeof getDict>>["dict"];
  profile: Awaited<ReturnType<typeof getSiteProfile>> | null;
}) {
  const keyword = sp.keyword?.trim();
  const prefs = { view: sp.view, sort: sp.sort, limit: sp.limit };
  let data: ResurrectionEnvelope;
  try {
    data = await getResurrections({
      sort: prefs.sort,
      limit: prefs.limit,
      page: sp.p,
      keyword,
    });
  } catch (error) {
    return (
      <ErrorPanel
        error={normalizeError(error)}
        retryHref={withParamOn(path, sp, "p", sp.p)}
      />
    );
  }
  const { items, total } = data;
  const view = parseView(sp.view);
  const pageSize = libraryPageSize(sp);
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (data.page > last) {
    redirect(withParamOn(path, sp, "p", last > 1 ? String(last) : undefined));
  }
  const cats = profile?.categories ?? [];
  const t = dict.resurrect;
  const catIcons = Object.fromEntries(
    cats.flatMap((c) => c.icon_key ? [[c.id, c.icon_key]] : []),
  ) as Record<number, string>;
  const hiddenCols = new Set(profile?.view_hidden?.columns ?? []);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4">
        <form method="get" action={path} className="preserve-filter">
          {Object.entries(prefs).map(([name, value]) => value && (
            <input type="hidden" key={name} name={name} value={value} />
          ))}
          <label className="preserve-filter__keyword">
            {/* 不显示「关键词」字样（2026-12-25 站长要求）；占位文案仍在，
                可访问名称用 aria-label 保留——裸 input 没有 label 文本就读不出 */}
            <input
              type="search"
              name="keyword"
              maxLength={100}
              defaultValue={keyword}
              placeholder={dict.preserve.keywordPh}
              aria-label={dict.preserve.keyword}
            />
          </label>
          <button className="brand-button" type="submit">
            {dict.requests.search}
          </button>
          {keyword && (
            <a
              href={withParamOn(path, prefs, "keyword", undefined)}
              className="preserve-filter__reset"
            >
              {dict.preserve.reset}
            </a>
          )}
        </form>
        <div className="flex flex-wrap items-center gap-3">
          {view === "table" && (
            <TorrentsColSettings
              initialHidden={[]}
              siteHidden={[...hiddenCols]}
            />
          )}
          <LibraryViewSwitch
            {...{ dict, sp, view, pageSize }}
            basePath={path}
          />
        </div>
      </div>
      <p className="num px-4 pb-2 text-xs text-sub">
        {fmt(dict.torrents.total, { n: total })}
      </p>
      {items.length === 0 ? (
        <p className="py-10 text-center text-sub">{t.empty}</p>
      ) : (
        <TorrentListViews
          {...{ view, items: items as never, dict, sp, catIcons, hiddenCols }}
          withParam={(s, k, v) => withParamOn(path, s, k, v)}
          toggleSort={toggleSort}
          colors={colorMap(cats)}
          itemActions={Object.fromEntries(items.map((item) => [
            item.id,
            item.can_claim === false ? (
              <small className="text-xs text-sub">{t.ownTorrent}</small>
            ) : (
              <ResClaimExtra
                torrentId={item.id}
                hours={item.required_hours}
                sparks={item.reward_sparks}
              />
            ),
          ]))}
          extraHead={t.colRescue}
        />
      )}
      <LibraryPager {...{ dict, sp, total, pageSize }} basePath={path} />
    </>
  );
}
