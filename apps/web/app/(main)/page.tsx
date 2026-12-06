import Link from "next/link";
/* 首页移动端样式（2026-11-02 重设计）：路由级加载，只服务首页这一条路由
   （同 arcade.css 的纪律：不挂 globals.css 根链让全站 90+ 页都下载）。 */
import "@/app/styles/home-mobile.css";
import "@/app/styles/ux-product.css";
import "@/app/styles/ux-home.css";
import { api, paged } from "@/lib/api-client";
import { getDict } from "@/i18n/server";
import { dateLocale } from "@/i18n/config";
import { getSiteProfile } from "@/lib/site-profile";
import type { Page, TorrentListItem } from "@fluxtorrent/domain-types";
import { HomeSections } from "@/components/home-sections";
import { ShjHero } from "@/components/shj-hero";
import { homeMeSummary, type HomeMeRaw } from "./_parts/home-me-summary";
import type { HomeData } from "@/components/home-data";
import {
  LatestPosters,
  PosterRibbon,
  type PosterItem,
} from "@/components/latest-posters";
import { HomeCategoryGuide } from "@/components/home-category-guide";
import { RecentViewsStrip } from "@/components/recent-views-strip";
import { Badge } from "@/components/ui/badge";
import {
  parseHomeLayout,
  type HomeSectionMeta,
} from "@/components/home-layout";

export const dynamic = "force-dynamic";

/** 首页（参考站 index.php 像素级复刻）：
 *  社区新鲜事 + 签到日历 → 新增资源统计图表 → 站点数据三列 + 幸运大转盘 → 免责/友链 → 最新种子海报墙 */
export default async function HomePage() {
  const { dict, locale } = await getDict();
  // showcase 模块键（0209 P2-18 接真）：海报墙此前只受排版控制，模块键空转——
  // 现在关 showcase = 不拉不渲染（与其它模块同口径）
  const profile = await getSiteProfile().catch(() => null);
  const showcaseOn = profile?.modules?.showcase !== false;
  // 加速批（2026-11-26）：promos/overview/home/latest 四路数据此前逐段
  // await，TTFB 是四段内网往返之和；它们相互独立（latest 的显隐判断
  // 只在渲染侧消费 homeData，不需要先等 home 才发起请求），改一次并发，
  // TTFB 变四段中的最慢一段。latest 无条件拉取：showcase 关闭时多花的
  // 一次查询换来首屏并发，渲染侧仍按 showcaseOn/showLatest 裁剪显隐。
  const [promos, ov, homeData, latest] = await Promise.all([
    api
      .get<
        {
          id: number;
          title: string;
          url: string | null;
          badge: string | null;
        }[]
      >(
        "/api/v1/sticky-promos",
        // 真匿名口（handler 无 auth）：置顶促销条管理端配置驱动，
        // 60s data cache 省内网一跳（与编辑保存的全站可见时差 ≤60s 可接受）
        60,
      )
      .catch(() => []),
    // M3 移动问候条数据（/me/overview 摘要；失败回落 null 只渲染问候语）
    api.get<HomeMeRaw>("/api/v1/me/overview").catch(() => null),
    // 首页数据（SSR 直出，P1 修复）：一次取回完整 HomeData 传给 HomeSections，
    // 首屏即渲染真内容；后端未启动/异常时降级 null，HomeSections 客户端再拉
    api.get<HomeData>("/api/v1/home").catch(() => null),
    paged<TorrentListItem>("/api/v1/torrents", { limit: 12 }).catch(
      () => null,
    ),
  ]);
  const meSummary = homeMeSummary(ov, dateLocale(locale));
  const brandName = profile?.brand || dict.common.brand;
  // 驾驶舱多读 username / seeding：沿用同一份已取到的 overview，不新增请求
  const ovx = ov as (HomeMeRaw & {
    username?: string;
    seeding?: number;
    hr?: number;
    hr_unresolved?: number;
  }) | null;
  const meView =
    meSummary && ovx
      ? {
          ...meSummary,
          username: ovx.username ?? "",
          seeding: ovx.seeding ?? 0,
          hr: ovx.hr_unresolved ?? ovx.hr,
        }
      : meSummary;

  // 首页排版（0089 + 四审 L6 单源化）：是否显示海报墙、以及它排在第几格、占多宽，
  // 全部由同一份排版解析结果决定（清单来自 /home.home_sections，解析函数与
  // HomeSections / 后台编辑器共用），页面不再自己数 key、也不再硬拼末尾位置。
  let showLatest = true;
  if (homeData) {
    const layout = parseHomeLayout(
      homeData.home_layout,
      homeData.home_sections ?? [],
    );
    if (
      (homeData.home_sections?.length ?? 0) > 0 ||
      homeData.home_layout?.trim()
    )
      showLatest = layout.some((x) => x.key === "latest");
  }
  const showPosterWall = showLatest && showcaseOn;
  // 已通过审核的资源总数（home.site_data 同源计数）：空态据此区分「冷启动」
  // 与「有资源但都不是活种」两种口径
  const hasApproved = (homeData?.site_data?.torrents ?? 0) > 0;
  /** 首屏视觉带与最新资源海报墙共用同一份投影（不新增请求） */
  const posterItems: PosterItem[] = latest
    ? latest.items.map((t) => ({
        id: t.id,
        name: t.name,
        rating: t.rating ?? null,
        poster: t.poster ?? null,
      }))
    : [];
  /** 空态主视觉：站点顶级分类（来自已取的档案，无新增请求） */
  const topCategories = (profile?.categories ?? [])
    .filter((c) => !c.parent_id)
    .slice(0, 8)
    .map((c) => ({ id: c.id, name: c.name }));

  return (
    <div className="home-shell--mobile flex flex-col gap-4">
      {/* 板块顺序/占宽由 HomeSections 按排版清单统一决定；促销条/最近浏览/
          海报墙内容在这里服务端取好（首屏不退化成客户端取数），只把节点
          交出去占位（0542：promos/recent_views 也进排版体系）。 */}
      {/* S1 语义修复：首页模块化布局无自然主标题——补唯一 sr-only h1
          （各区块头已由 h1 降为 h2），供 SEO 与读屏器锚定页面主题。 */}
      <h1 className="sr-only">{brandName}</h1>
      {/* 山海经 Hero「山海图卷」：恒渲染、CSS 控显隐（其余三主题 display:none
          零布局影响）。主题皮肤不是板块，不进排版；玉牌数据与「站点数据」同源 */}
      <ShjHero
        brand={brandName}
        themeName={dict.common.themeShanhaijing}
        kicker={dict.home.shjKicker}
        sub={dict.home.shjSub}
        jades={
          homeData?.site_data
            ? [
                {
                  label: dict.home.shjJadeUsers,
                  value: homeData.site_data.users.toLocaleString(locale),
                },
                {
                  label: dict.home.shjJadeTorrents,
                  value: homeData.site_data.torrents.toLocaleString(locale),
                },
                {
                  label: dict.home.shjJadeSeeders,
                  value: homeData.site_data.seeders.toLocaleString(locale),
                },
                {
                  label: dict.home.shjJadePeers,
                  value: homeData.site_data.peers.toLocaleString(locale),
                },
              ]
            : []
        }
      />
      {/* 首屏视觉带：latest 板块的伴生首屏带（共用同一份海报投影），
          与海报墙联动不独立排序；空数据改分类引导卡 */}
      {posterItems.length > 0 ? (
        <PosterRibbon items={posterItems} />
      ) : (
        <HomeCategoryGuide categories={topCategories} />
      )}
      <HomeSections
        promos={
          promos.length > 0 ? (
            <ul
              className="flex flex-col gap-1 rounded-[var(--r-md)] border
                         border-[var(--tone-line)] bg-[var(--surface-sunken)]
                         px-3 py-2"
            >
              {promos.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-sm">
                  {p.badge && <Badge tone="warn">{p.badge}</Badge>}
                  {p.url ? (
                    <a
                      href={p.url}
                      className="font-bold text-link hover:underline"
                      target={p.url.startsWith("http") ? "_blank" : undefined}
                      rel="noreferrer"
                    >
                      {p.title}
                    </a>
                  ) : (
                    <span className="font-bold">{p.title}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null
        }
        recentViews={<RecentViewsStrip />}
        initialData={homeData}
        initialMods={profile?.modules ?? {}}
        me={meView}
        brand={brandName}
        latest={
          // 加速批：latest 已改无条件并发拉取，这里补回渲染闸——
          // showcase 关闭或排版不含 latest 时不再渲染（与旧口径等价）
          !showPosterWall ? null : latest === null ||
            latest.items.length === 0 ? (
            <section className="ux-latest-empty">
              <h2 className="ux-latest-empty__head">{dict.home.latest}</h2>
              {/* 主视觉=分类引导（不误导搜索用户）；发布/看活种降为次要动作 */}
              <HomeCategoryGuide categories={topCategories} compact />
              <p className="ux-latest-empty__note">
                {hasApproved
                  ? dict.torrent.emptyAliveTitle
                  : dict.home.empty}
              </p>
              <div className="ux-latest-empty__actions">
                {hasApproved ? (
                  <Link
                    href="/torrents?alive=0"
                    className="ux-btn ux-btn--ghost"
                  >
                    {dict.torrent.emptyAliveAction}
                  </Link>
                ) : (
                  <Link href="/upload" className="ux-btn ux-btn--ghost">
                    {dict.home.emptyAction}
                  </Link>
                )}
              </div>
            </section>
          ) : (
            <section className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between px-1">
                <h2 className="font-display">{dict.home.latest}</h2>
                <Link href="/torrents" className="text-xs py-3.5 -my-3.5">
                  {dict.home.viewAll}
                </Link>
              </div>
              <LatestPosters items={posterItems} />
            </section>
          )
        }
      />
    </div>
  );
}
