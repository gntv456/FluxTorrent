import { notFound } from "next/navigation";
import { api, ApiError } from "@/lib/api-client";
import { ErrorPanel } from "@/components/ui/error-panel";
import { normalizeError } from "@/lib/render-error";
import { promotionBadge } from "@/lib/format";
import {
  byId,
  catColor,
  colorMap,
  dictName,
  getSiteProfile,
  legacyDimName,
} from "@/lib/site-profile";
import { TorrentTags } from "@/components/torrent-tags";
import { TorrentManageLazy } from "@/components/torrent-detail-lazy";
import { PromoBuyButton } from "@/components/promo-buy-button";
import { Descr } from "@/components/torrent-detail-parts";
import { TorrentHead } from "@/components/torrent-detail-head";
import { TorrentPreviews } from "@/components/torrent-previews";
import { TorrentAnchorBar } from "@/components/torrent-anchor";
import { TorrentActionBarMount } from "@/components/torrent-actionbar-mount";
import { TorrentCrossseed } from "@/components/torrent-crossseed";
import { FoldMobile } from "@/components/fold-mobile";
import { TorrentRelated } from "@/components/torrent-related";
import type { GroupInfo } from "@/components/torrent-detail-blocks";
import { anchorDict } from "@/components/torrent-detail-dict";
import { TorrentSectionTabs } from "@/components/torrent-section-tabs";
import { relTime as rel } from "@/lib/rel-time";
import { TorrentDetailSide } from "./_parts/torrent-detail-side";
import { TorrentDetailClaim } from "./_parts/torrent-detail-claim";
import { TorrentSpecs } from "./_parts/torrent-detail-specs";
import { sectionTabs } from "./_parts/torrent-section-tabs-data";
import { getDict } from "@/i18n/server";
import type { SectionKindMeta } from "@/components/admin-sections-shared";
import { isStaffClass } from "@/lib/domain/user-class";
import { TorrentDutyNotice } from "@/components/torrent-duty-notice";
import { TorrentReviewBar } from "@/components/torrent-review-bar";
import { RecentViewTracker } from "@/components/recent-view-tracker";
import { requireActiveSession } from "@/components/session-gate";
import type { Aggregate } from "./_parts/torrent-detail-metadata";
import "@/app/styles/ux-product.css";

export const dynamic = "force-dynamic";

// Next 要求 generateMetadata 从 page 导出；实现与 Aggregate 契约见 _parts。
export { generateMetadata } from "./_parts/torrent-detail-metadata";

export default async function TorrentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tid = Number(id);
  if (!Number.isFinite(tid)) notFound();
  // V-08 受限会话：未开两步验证的高危账号取不到 aggregate，就地拦下给出路
  const sessionGate = await requireActiveSession();
  if (sessionGate) return sessionGate;
  // 详情页首屏（方案批次三）：一次 /aggregate 带回七块数据，RTT 6 → 1。
  // 后端对只读辅助块失败降级为空、torrent/detail 失败才 404，语义与旧版等价。
  // group（publish 模块）下一批并入；subtitles 仍由客户端组件拉取；snatches 懒加载不变。
  const enc = encodeURIComponent(tid);
  // 加速批七期：group/collections 在 aggregate 前并发挂起（tid 解析后即知，
  // 不依赖响应）；section-dict 依赖 aggregate 的 category_id 留在第二段。
  const dictP = getDict();
  const groupP = api
    .get<GroupInfo>(`/api/v1/torrents/${enc}/group`).catch(() => null);
  const collectionsP = api
    .get<{ id: number; kind: string; name: string }[]>(
      `/api/v1/torrents/${enc}/collections`,
    )
    .catch(() => []);
  const { dict, locale } = await dictP;
  let agg: Aggregate;
  try {
    agg = await api.get<Aggregate>(`/api/v1/torrents/${enc}/aggregate`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    // 非 404 异常此前直接 rethrow → 全局 error 页丢掉站内壳与面包屑。
    // 照列表页口径就地渲染 ErrorPanel，保留上下文与重试。
    return (
      <ErrorPanel
        error={normalizeError(e)}
        retryHref={`/torrent/${tid}`}
        desc={dict.review.detailLoadFailed}
      />
    );
  }
  const { torrent: t, detail: ext, files, thanks, comments } = agg;
  // 聚合组（0069）：无组/接口失败时静默降级
  const group = await groupP;
  // 所属合集（0157）：一种可入多个合集/系列
  const inCollections = await collectionsP;

  // 当前用户（0184 编辑表单推荐位 staff 判定 + 元数据源口径）；第二段并发
  const [me, profile, secDictAll] = await Promise.all([
    api.get<{ class_id?: number }>("/api/v1/me").catch(() => null),
    getSiteProfile().catch(() => null),
    api
      .get<
        Record<string, { id: number; name: string }[]> & {
          kinds?: SectionKindMeta[];
        }
      >(
        // 真匿名口 60s data cache（变体按 URL 分键）
        `/api/v1/section-dict?category_id=${t.category_id}`,
        60,
      )
      .catch(() => null),
  ]);
  // E6 视图布局：段落隐藏门（空集=全显示；模块开关仍优先，无数据仍不渲染）
  const sectOn = (k: string) =>
    !(profile?.view_hidden?.sections ?? []).includes(k);
  const isStaff = isStaffClass(me?.class_id);
  // 字幕面板显隐（0146 模块开关 + view_hidden 双门，锚点条同源）
  const subOn = sectOn("subtitles") && profile?.modules?.subtitles !== false;
  // MediaInfo 站型门（0184）：metaSources 含 mediainfo 才给 tab
  const miOn = (profile?.metadata_sources ?? []).includes("mediainfo");
  // 分类/学段/媒介/版本词表全部取自站点档案（后端为唯一真值源）；
  // 档案不可用时 editCats 为空——下拉只剩「请选择」、名称回落 #id，
  // 不再拿另一套硬编码词表顶替（那正是分类显示 bug 的源头）
  const editCats = profile?.categories ?? [];
  const td = profile?.torrent_dicts ?? {};
  const editKinds = secDictAll?.kinds ?? [];
  const editDict: Record<string, { id: number; name: string }[]> = {};
  for (const k of editKinds) editDict[k.kind] = secDictAll?.[k.kind] ?? [];
  // 当前多维属性值（B2：detail.sections = kind → {dict_id, name, values[]}；
  // 编辑表单按 field_type 自行取初值——枚举用 dict_id、自由值/多值用 values）
  const editSecVals = Object.fromEntries(
    Object.entries(ext?.sections ?? {}).map(([k, v]) => [
      k,
      { dict_id: v.dict_id, values: v.values },
    ]),
  );
  const d = dict.tdetail;
  // PM2-1：下载前告知用同一份促销口径（列表/卡片/详情共用 promotionBadge）
  const promo = promotionBadge(t.promotion);
  const promoLabel = promo
    ? dict.promotion[promo.key] : dict.uxOpt.dutyPromoNone;
  // 分类名映射（可序列化，供 Client 组件 TorrentRelated 用；函数 prop 过不了
  // RSC 边界——「Functions cannot be passed directly to Client Components」）
  const catMap = byId(editCats);
  const category = dictName(catMap, t.category_id);
  const catC = catColor(colorMap(profile?.categories ?? []), t.category_id);
  // 促销剩余时间（同类站「x天x时」口径）
  const leftMs = t.promotion_ends_at
    ? new Date(t.promotion_ends_at).getTime() - Date.now() : 0;
  const left = leftMs > 0
    ? `${Math.floor(leftMs / 86400000)}${d?.dayUnit}` +
      `${Math.floor((leftMs % 86400000) / 3600000)}${d?.hourUnit}` : null;
  // 相对时间（同类站通用口径）：走 lib 的纯函数，别把闭包传过客户端边界
  const relTime = (iso: string) => rel(iso, d);

  return (
    <article className="td-page">
      <RecentViewTracker torrentId={t.id} name={t.name} />
      {/* ===== 面包屑（阳光口径：资源库 / 分类 · ID） ===== */}
      <nav className="td-crumbs" aria-label={dict.review.ariaBreadcrumb}>
        <a href="/torrents">{dict.nav.library}</a>
        <span aria-hidden>›</span>
        <a href={`/torrents?category_id=${t.category_id}`}>{category}</a>
        <span className="td-crumbs__id">#{t.id}</span>
      </nav>

      {/* staff：待审种子详情页审核条（审核 / 一键通过） */}
      {isStaff && <TorrentReviewBar id={t.id} status={t.approval_status} />}

      {/* ===== 双栏骨架（设计稿 §4：head 通栏 + 左主栏 + 右信息栏） ===== */}
      <div className="td-layout">
        {/* ===== 海报头（同类站通用口径：左海报 + 右主信息 + 操作行） ===== */}
      <TorrentHead
        t={t} ext={ext} dict={dict} locale={locale} left={left}
        category={category}
        categoryColor={catC}
        relTime={relTime} ripLogs={agg.logs}
        tags={
          agg.tags.dict.length + agg.tags.mine.length > 0 ? (
            <TorrentTags torrentId={t.id} initial={agg.tags} />
          ) : undefined
        }
        manage={
          <>
            <PromoBuyButton
              torrentId={t.id}
              approved={t.approval_status === 1}
            />
            <TorrentDetailClaim
              state={ext?.preserve}
              preserveOn={profile?.modules?.preserve}
              torrentId={t.id}
              dict={dict}
            />
            {(isStaff || !!ext?.is_owner) && (<TorrentManageLazy
              torrentId={t.id} name={t.name} smallDescr={t.small_descr}
              descr={ext?.descr ?? null} anonymous={t.anonymous}
              categoryId={t.category_id} price={ext?.price ?? 0}
              posterUrl={t.poster} mediainfo={ext?.mediainfo ?? null}
              nfo={agg.nfo} doubanId={ext?.douban_id ?? null}
              tmdbId={ext?.tmdb_id ?? null} tmdbUrl={ext?.tmdb_url ?? null}
              hrPunish={ext?.hr_punish_publisher ?? false}
              sections={editSecVals} secKinds={editKinds} secDict={editDict}
              cats={editCats} seeders={t.seeders} imdbId={t.imdb_id ?? null}
              tagDict={agg.tags.dict} tagMine={agg.tags.mine}
              posState={ext?.pos_state ?? 0} pickType={ext?.pick_type ?? 0}
              posStateUntil={ext?.pos_state_until ?? null} isStaff={isStaff}
              canManage={isStaff || !!ext?.is_owner}
              approved={t.approval_status === 1}
              metaSources={profile?.metadata_sources} autoOpen={sp.edit === "1"}
            />
            )}
          </>
        }
      />

      {/* ===== 移动端锚点条（样图网格行，常驻吸顶；桌面返回 null，
          导航由右信息栏承担；dict 传 5 键切片 anchorDict 防 RSC 泄漏） ===== */}
      <TorrentAnchorBar
        descr={sectOn("descr") && !!ext?.descr}
        files={sectOn("files") && files.length > 0 ? files.length : null}
        subtitles={subOn}
        comments={sectOn("comments") ? comments.length : null}
        dict={anchorDict(dict)}
      />
      <div className="td-main">
      {/* ===== 规格徽章条（本地完善版：独立卡片，置主栏首位） ===== */}
      <TorrentSpecs t={t} ext={ext} category={category} dict={dict} />

      {/* 标签（0173 移入头部） */}
      {/* ===== 简介（桌面展开；移动端 M5.8 收进折叠条降噪） ===== */}
      {sectOn("descr") && ext?.descr && (
        <FoldMobile title={dict.torrent.descrTitle} id="td-sec-descr">
          <div className="td-descr__body">
            <Descr text={ext.descr} />
          </div>
        </FoldMobile>
      )}

      {/* ===== 主栏标签组（省高改版 2026-11-13）：简介之外的折叠段落收进
          一个 tab 卡片——桌面 tab 切换（未访问 tab 零请求零 DOM，与 Fold
          门卫同语义），≤768 回落平铺折叠（锚点条形态不变）。
          自隐型组件（试读/辅种：清单客户端才知道空）不进 tabs，随其后
          平铺渲染。节点数组由 _parts/torrent-section-tabs-data 服务端组装。 */}
      <TorrentSectionTabs
        navLabel={dict.torrent.anchorNav}
        items={sectionTabs({
          sectOn, subOn, miOn, dict, d, t, ext, files, agg, group,
          comments, thanks, inCollections, locale,
        })}
      />

      {/* 试读 / 试听（0337）：清单懒加载，空清单且无管理权时整段不渲染 */}
      <TorrentPreviews
        torrentId={t.id}
        canManage={isStaff || !!ext?.is_owner}
      />

      {/* 0486：辅种插件，未启用/无命中时组件自身返回 null */}
      <TorrentCrossseed torrentId={t.id} label={dict.torrent.crossseed} />

      {/* InfoHash：无感谢者时 tabs 不收（thankers 段缺席），独立成段 */}
      {sectOn("infohash") && thanks.length === 0 && (
        <p className="td-infohash">
          <b>{dict.torrent.infoHash}</b> · {t.info_hash.trim()}
        </p>
      )}
      {/* PM2-1 下载前告知：UI 审查 #6 收进 .td-main——它原无 grid-area，
          被 auto 放进隐式第 3 行，与 InfoHash 间隔了 597px 空白 */}
      <TorrentDutyNotice
        dict={dict}
        torrentId={t.id}
        promotionLabel={promoLabel}
      />
      </div>

      {/* ===== 右信息栏（rail）：同列 flex 紧排——根治网格跨行均摊致 rel 下坠 ===== */}
      <div className="td-rail">
        <TorrentDetailSide
          t={t} ext={ext} files={files} category={category} staff={isStaff}
          inCollections={inCollections} dict={dict} locale={locale}
          relTime={relTime}
        />
        <div className="td-side-rel">
          {sectOn("related") && (
            <TorrentRelated torrentId={t.id} catMap={catMap} />
          )}
        </div>
      </div>
      </div>
      {/* M3：<md 底部固定操作条（收藏/复制/下载/更多，键盘弹出自动让位） */}
      <TorrentActionBarMount
        torrentId={t.id} name={t.name}
        price={ext?.price} purchased={ext?.purchased} isOwner={ext?.is_owner}
        labels={{ fav: "☆", copy: "⧉", download: "⬇" }}
      />
    </article>
  );
}
