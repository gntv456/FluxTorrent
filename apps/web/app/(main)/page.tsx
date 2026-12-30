/* 首页移动端样式（2026-11-02 重设计）：路由级加载，只服务首页这一条路由
   （同 arcade.css 的纪律：不挂 globals.css 根链让全站 90+ 页都下载）。 */
import "@/app/styles/home-mobile.css";
import "@/app/styles/ux-product.css";
import "@/app/styles/ux-home.css";
import "@/app/styles/latest-resources.css";
import { api } from "@/lib/api-client";
import { getDict } from "@/i18n/server";
import { dateLocale } from "@/i18n/config";
import { getSiteProfile } from "@/lib/site-profile";
import { getHomeData } from "@/lib/home-server";
import { getLatestResources } from "@/lib/home-latest";
import {
  getMeOverview, requireActiveSession,
} from "@/components/session-gate";
import { HomeSections } from "@/components/home-sections";
import { ShjHero } from "@/components/shj-hero";
import { homeMeSummary } from "./_parts/home-me-summary";
import { RecentViewsStrip } from "@/components/recent-views-strip";
import { Badge } from "@/components/ui/badge";
import { parseHomeLayout } from "@/components/home-layout";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [{ dict, locale }, profile, ov] = await Promise.all([
    getDict(), getSiteProfile(), getMeOverview(),
  ]);
  if (ov?.twofa_restricted) return requireActiveSession();
  const [promos, homeData] = await Promise.all([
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
    getHomeData(),
  ]);
  const meView = homeMeSummary(ov, dateLocale(locale));
  const brandName = profile.brand || dict.common.brand;
  const layout = homeData
    ? parseHomeLayout(homeData.home_layout, homeData.home_sections ?? [])
    : null;
  // /home 暂时失败时保留候选数据，恢复后由客户端按真实排版决定是否展示。
  const showLatest = profile.modules?.showcase !== false &&
    (!layout || layout.some(({ key }) => key === "latest"));
  const latest = showLatest
    ? await getLatestResources().catch(() => null)
    : null;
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
          homeData?.site_data && layout?.some(({ key }) => key === "site_data")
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
      <HomeSections
        key={ov?.id}
        categories={topCategories}
        latest={latest}
        promos={
          promos.length > 0 ? (
            <ul
              className="flex flex-col gap-1 rounded-[var(--r-md)] border
                         border-[var(--tone-line)] bg-[var(--surface-sunken)]
                         px-3 py-2"
            >
              {promos.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-2
                             text-sm wrap-anywhere"
                >
                  {p.badge && <Badge tone="warn">{p.badge}</Badge>}
                  {p.url ? (
                    <a
                      href={p.url}
                      className="inline-flex min-h-11 items-center font-bold
                                 text-link hover:underline"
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
        recentViews={<RecentViewsStrip userId={ov?.id} />}
        initialData={homeData}
        initialMods={profile?.modules ?? {}}
        me={meView}
        brand={brandName}
      />
    </div>
  );
}
