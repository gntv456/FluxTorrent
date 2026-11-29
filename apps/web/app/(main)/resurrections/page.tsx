import { getResurrections } from "@/lib/data";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import { getDict } from "@/i18n/server";
import {
  getSiteProfile,
  colorMap,
} from "@/lib/site-profile";
import { fmt } from "@/i18n/config";
import type {
  TorrentsSP,
} from "@/app/(main)/torrents/_parts/torrents-utils";
import { parseView } from "@/app/(main)/torrents/_parts/torrents-utils";
import { TorrentListViews } from "../torrents/_parts/llv";
import { TorrentsColSettings } from "../torrents/_parts/tcs";
import {
  LibraryViewSwitch,
  LibraryPager,
  libraryPageSize,
  withParamOn,
} from "@/app/(main)/torrents/_parts/library-page-shell";
import { LibraryTabs } from "../torrents/_parts/library-tabs";
import { ResClaimExtra } from "@/components/res-claim-extra";
import { ResMineSection } from "@/components/res-mine-section";
import { requireModule } from "@/components/module-gate";

export const dynamic = "force-dynamic";

/** 拯救区（0073 Graveyard 口径，2026-11-29 站长口径定稿）：
 *  列表与资源库完全同款——视图切换药丸 + 批量勾选表格/卡片/海报墙 +
 *  翻页 + 列设置全部走 /torrents 原装件；认领列由 rowExtra 槽注入。
 *  「拯救区 / 我的复活任务」URL 标签切换（?tab=mine，2026-11-29 站长口径，
 *  折叠岛退役）：mine 标签服务端取 /resurrections/mine 渲染。 */
type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ResurrectionsPage({
  searchParams,
}: {
  searchParams: SP;
}) {
  const gate = await requireModule("resurrections");
  if (gate) return gate;
  const spRaw = await searchParams;
  const sp: TorrentsSP = Object.fromEntries(
    Object.entries(spRaw).map(([k, v]) => [
      k,
      Array.isArray(v) ? v.join(",") : v,
    ]),
  );
  const tab = sp.tab === "mine" ? "mine" : "list";
  const [dictPack, profile, dataOrErr] = await Promise.all([
    getDict(),
    getSiteProfile().catch(() => null),
    getResurrections(sp).then((v) => v, (e: unknown) => e),
  ]);
  const { dict, currency } = dictPack;
  const view = parseView(sp.view);
  const pageSize = libraryPageSize(sp);
  const cats = profile?.categories ?? [];
  const catIcons = Object.fromEntries(
    cats.filter((c) => c.icon_key).map((c) => [c.id, c.icon_key]),
  ) as Record<number, string>;
  const catColors = colorMap(profile?.categories ?? []);
  const isErr =
    dataOrErr instanceof Error ||
    !(dataOrErr as { items?: unknown } | null)?.items;
  if (isErr) {
    return (
      <ErrorPanel
        error={normalizeError(dataOrErr)}
        retryHref="/resurrections"
      />
    );
  }
  const data = dataOrErr as Awaited<ReturnType<typeof getResurrections>>;
  const { items, total } = data;
  const hiddenCols = new Set(profile?.view_hidden?.columns ?? []);
  return (
    <div className="preserve-page">
      {/* Hero：与保种区同族版式（拯救区配色沿用保种绿） */}
      <section className="brand-utility-hero preserve-hero">
        <span className="preserve-hero__mark" aria-hidden="true">
          🌱
        </span>
        <span className="preserve-hero__copy">
          <small>RESCUE · REVIVE · REWARD</small>
          <strong>{dict.resurrect.title}</strong>
          <span>{dict.resurrect.note.replaceAll("{magic}", currency)}</span>
        </span>
      </section>

      <section className="brand-panel preserve-list-card">
        <div className="preserve-list-card__heading">
          <h1>🌱 {dict.resurrect.title}</h1>
          <LibraryTabs
            basePath="/resurrections"
            sp={sp}
            current={tab}
            label={dict.resurrect.title}
            items={[
              { key: "list", label: dict.resurrect.title },
              { key: "mine", label: dict.resurrect.mine } ]}
          />
        </div>
        {tab === "mine" ? <ResMineSection /> : (
          <>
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
                  basePath="/resurrections"
                  sp={sp}
                  view={view}
                  pageSize={pageSize}
                />
              </div>
            </div>
            {items.length === 0 ? (
              <p className="py-10 text-center text-sub">
                {dict.resurrect.empty}
              </p>
            ) : (
              <TorrentListViews
              view={view}
              items={items as never}
              dict={dict}
              sp={sp}
            withParam={(s, k, v) =>
              withParamOn("/resurrections", s, k, v)
            }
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
              rowExtra={(t) => <ResClaimExtra torrentId={t.id} />}
              extraHead={dict.resurrect.claimBtn}
            />
            )}
            <LibraryPager
              dict={dict}
              basePath="/resurrections"
              sp={sp}
              total={total}
              pageSize={pageSize}
            />
          </>
        )}
      </section>
    </div>
  );
}
