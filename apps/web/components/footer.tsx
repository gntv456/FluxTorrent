import Link from "next/link";
import { PANEL_BRAND } from "@/lib/ui-classes";
import { getDict } from "@/i18n/server";
import { getSiteStats, getMenuItems, type SiteStats } from "@/lib/data";
import { fmt } from "@/i18n/config";
import { formatBytes } from "@/lib/format";
import { MenuItemLink } from "@/components/custom-menu";
import { getSiteProfile } from "@/lib/site-profile";
import { api } from "@/lib/api-client";

/** 帮助区/快捷导航共用的链接样式（长类名抽常量守行宽门禁） */
const FOOTER_LINK =
  "inline-flex min-h-11 items-center py-1.5 text-sm text-link hover:text-[var(--sky-text)]";

/**
 * 页脚：
 * 站点信息 / 快捷导航 / 帮助 三栏卡片 + 运行统计条 + 免责声明 + 版权条。
 * 统计接口需登录，未登录时该条自动隐藏（页面其余部分照常渲染）。
 * IA-5（DS-PLAN-01 W-11）：版权条带程序版本（/api/v1/about 的
 * product+version）——六站横评三家页脚直显版本，是行业惯例；
 * 版本拉取失败不影响页脚其余部分（about 接口失败时省略版本号）。
 */
export async function Footer() {
  const { dict } = await getDict();
  const stats = (await getSiteStats()) as SiteStats | null;
  const customLinks = await getMenuItems("footer");
  const year = new Date().getFullYear();
  // 版权条动态化：站名（site_name）+ 建站日期（datefounded）——通用建站口径，
  // 不再内嵌任何具体站名；日期缺省退当前年份
  const profile = await getSiteProfile();
  const siteName = profile.brand || "FluxTorrent";
  const foundedDate = profile.founded || String(year);
  // 模块开关过滤（二审 G2-8 修复）：关闭的站页脚不留死入口；
  // 缺键视为开（与 requireModule 口径一致）。helpLinks/links 共用。
  const mod = (k: string) => profile.modules[k] !== false;
  // 帮助区链接（0423 补 /clients；0495 补 /wiki；2026-12-22 补 /help）：
  // wiki 同按模块开关过滤；帮助中心恒可见（自助入口）
  const helpLinks = [
    { href: "/help", label: dict.help.title },
    { href: "/rules", label: dict.footer.rules },
    { href: "/faq", label: dict.footer.faq },
    ...(mod("wiki") ? [{ href: "/wiki", label: dict.footer.wiki }] : []),
    { href: "/ban-log", label: dict.footer.banlog },
    { href: "/clients", label: dict.footer.clients },
  ];
  // IA-5：版本号与 about 页同源（/api/v1/about），失败静默省略
  const about = await api
    .get<{ product: string; version: string }>("/api/v1/about")
    .catch(() => null);

  const links = [
    { href: "/", label: dict.nav.home },
    { href: "/torrents", label: dict.nav.library },
    { href: "/torrents?official=1", label: dict.nav.official },
    ...(mod("forums") ? [{ href: "/forums", label: dict.nav.forums }] : []),
    { href: "/top", label: dict.nav.top },
    // 会员列表（2026-12-22 IA 优化）：此前只有 /users/[id] 页脚一条链接可达
    { href: "/users", label: dict.users.title },
    ...(mod("requests")
      ? [{ href: "/requests", label: dict.nav.requests }]
      : []),
  ];

  return (
    // mt：内容与页脚之间唯一的间隔（2026-12-13 由 40 收到 24——此前与 main 的
    // 底部内边距叠成 96+px 空档，见 (main)/layout.tsx）。手机端页脚在底部菜单
    // 之上，同样不需要更大的间隔。pb：手机端避开底部菜单由 ui.css 的
    // --tabbar-safe 规则覆盖。
    <footer className="mt-6 border-t border-line bg-[var(--compat-bg)] pb-20 lg:pb-6">
      <div className="mx-auto w-full max-w-[1760px] px-4 pt-6 md:px-6">
        {/* 三栏信息卡片。手机端（2026-12-06 站长拍板）四块全收起——页尾
            太占地方，只留末尾一行版权；入口抽屉/底部菜单里都有。 */}
        <div className="hidden gap-4 md:grid md:grid-cols-3">
          <div className={PANEL_BRAND}>
            <h2 className="font-display text-sm font-bold text-ink">
              {dict.footer.aboutTitle}
            </h2>
            <p className="mt-2 flex items-start gap-2 text-sm text-sub">
              <span aria-hidden className="text-xl">
                🌱
              </span>
              {/* 站点简介（0088）：后台 site_settings.site_desc 可配，留空回落字典默认 */}
              {profile.site_desc || dict.footer.about}
            </p>
          </div>
          <div className={PANEL_BRAND}>
            <h2 className="font-display text-sm font-bold text-ink">
              {dict.footer.linksTitle}
            </h2>
            <ul className="mt-1 flex flex-wrap gap-x-4">
              {links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    prefetch={false}
                    className={FOOTER_LINK}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
              {/* 自定义菜单（location=footer）：追加在快捷导航末尾 */}
              {customLinks.map((m) => (
                <li key={`m${m.id}`}>
                  <MenuItemLink
                    item={m}
                    className={FOOTER_LINK}
                  />
                </li>
              ))}
            </ul>
          </div>
          <div className={PANEL_BRAND}>
            <h2 className="font-display text-sm font-bold text-ink">
              {dict.footer.helpTitle}
            </h2>
            <ul className="mt-1 flex flex-wrap gap-x-4">
              {helpLinks.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    prefetch={false}
                    className={FOOTER_LINK}
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* 运行统计条（登录后可见；手机端收起） */}
        {stats && (
          <div className="mt-4 hidden flex-wrap items-center justify-center gap-x-6 gap-y-1 rounded-[var(--r-md)] border border-[var(--compat-line)] bg-[var(--compat-paper)] px-4 py-2 text-center text-xs font-bold text-[var(--compat-orange-dark)] md:flex">
            <span>👥 {fmt(dict.footer.statsUsers, { n: stats.users })}</span>
            <span>
              🌱 {fmt(dict.footer.statsTorrents, { n: stats.torrents })}
            </span>
            <span>
              📦{" "}
              {fmt(dict.footer.statsSeedSize, {
                n: formatBytes(stats.seed_size),
              })}
            </span>
            {/* 全断种降级（0283 P2）：种子全断且做种总量为 0 时，「无种 N」
                与「N 种子」并排观感差（冷启动站点第一天全死）。改发种引导。 */}
            {stats.torrents > 0 &&
            stats.dead === stats.torrents &&
            stats.seed_size === 0 ? (
              <Link
                href="/upload"
                className="inline-flex min-h-11 items-center
                           underline decoration-dotted"
              >
                {dict.footer.allDeadHint}
              </Link>
            ) : (
              <span>💀 {fmt(dict.footer.deadTorrents, { n: stats.dead })}</span>
            )}
          </div>
        )}

        {/* 免责声明 + 版权条（免责声明手机端收起）。
            手机端（2026-12-13 站长：手机页脚太高，三轮）只留版权、靠左：
            「Powered by …」手机端不显示（关于页入口由版权行本身承担），
            宽度上限到中间「发布」圆钮左缘之前（ui.css 的 .footer-copyright
            规则），与圆钮横向错开——页脚不必再靠垫高避开它。放不下就折行，
            不截断（经过与取舍写在 ui.css 那段注释里）。
            桌面三栏卡片 + 免责声明 + 居中上下两排照旧。 */}
        <div
          className="mt-2 text-center md:mt-4 md:border-t md:border-dashed
                     md:border-[var(--compat-line-soft)] md:pt-3"
        >
          <p
            className="hidden text-[0.75rem] leading-relaxed text-sub md:block"
          >
            {dict.footer.disclaimer}
          </p>
          <p
            className="text-[0.75rem] leading-snug text-sub md:mt-1
                       md:leading-normal"
          >
            {/* 可点高度保持 44（项目 --tap-min）：曾试过手机端收到 36，低于
                base.css 的触控下限——触控门禁是棘轮式只拦「变多」，新出现的
                小尺寸类它不报，门禁绿 ≠ 合格。手机端的 44 由 .footer-copyright
                的 min-height 给出。
                两段（站名 / 日期）分别包 span：手机端宽度不够时日期整体掉到
                第二行。四语模板都是「(c) {site} {date}」，日期在末尾；站名段
                用 date="" 渲染模板再去掉尾部空格，保持各语言的标点写法。 */}
            <Link
              href="/about"
              className="footer-copyright max-w-full text-sub
                         hover:text-[var(--sky-text)]
                         md:inline-flex md:min-h-11 md:items-center"
            >
              <span className="fc-site">
                {fmt(dict.footer.copyright, {
                  site: siteName,
                  date: "",
                }).trimEnd()}
                {/* 站名与日期的间隔：flex 容器会丢弃子项之间的纯空白文本节点
                    （JSX 的 {" "} 不占宽度），所以在站名段末尾放一个不换行
                    空格——一行时它是间隔；日期掉到第二行时第二行从日期自身
                    开始、仍然左对齐。别改用只写在手机块里的 margin-left：
                    桌面端会粘成「FluxTorrent2026-09-01」。 */}
                {"\u00a0"}
              </span>
              <span className="fc-date">{foundedDate}</span>
            </Link>
            <span aria-hidden className="hidden md:inline">
              {" · "}
            </span>
            <Link
              href="/about"
              className="hidden min-h-11 items-center text-link
                         hover:text-[var(--sky-text)] md:inline-flex"
            >
              {about
                ? `Powered by ${about.product} ${about.version}`
                : "Powered by FluxTorrent"}
            </Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
