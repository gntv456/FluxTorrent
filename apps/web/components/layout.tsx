import { Suspense } from "react";
import { getDict } from "@/i18n/server";
import {
  educationGradeOptions,
  getSiteProfile, getSiteDims, getEducationSubjects,
} from "@/lib/site-profile";
import { BrandLink } from "@/components/brand-link";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ExamCapsule } from "@/components/exam-capsule";
import { ThemeToggle } from "@/components/theme-toggle";
import { DensityToggle } from "@/components/density-toggle";
import { UserMenu } from "@/components/user-menu";
import { StaffDutyBadge } from "@/components/staff-duty-badge";
import { MainMenu } from "@/components/main-menu";
import { CustomMenu } from "@/components/custom-menu";
import { Icon } from "@/components/icons";
import { getMenuItems } from "@/lib/data";
import { buildNav } from "@/lib/nav-menu";
import { MobileNavShell } from "@/components/mobile-nav-shell";
import { GlobalSearch } from "@/components/global-search";
import { CommandPalette } from "@/components/command-palette";
import { buildPaletteSections, makeNavKeywords } from "@/lib/nav-keywords";
import { utilityNavItems } from "@/lib/nav-utility";
import { TabLink } from "@/components/tab-link";
import { getMeOverview } from "@/components/session-gate";
import { formatBytes } from "@/lib/format";

/**
 * Seedlight 页头：单行导航条（logo 居左 + 一级/更多菜单居中 + 主题/语言/头像弹窗居右）。
 * 用户栏（userbar）已收进头像弹窗（0147，同类站 同类站布局口径）——导航条整条吸顶。
 */
export async function Header() {
  const { dict, locale, currency } = await getDict();
  const [profile, dims, educationSubjects] = await Promise.all([
    getSiteProfile(), getSiteDims(), getEducationSubjects(),
  ]);
  /** 模块开关（U1 §6.2）：缺键视为开（T3 缺省=现状），与 API 侧 default_on 口径一致 */
  const mod = (k: string) => profile.modules[k] !== false;
  const brand = profile.brand || dict.common.brand;
  // 自定义菜单（location=topbar，nav.custom_enabled 开启时接口才返回非空）
  const customItems = await getMenuItems("topbar");
  // 抽屉用户摘要（M2）：失败回落游客文案，不阻塞页头。
  // 0446：摘要不再带 spark（主菜单不显魔力，余额在头像弹窗/我的火花）
  const ov = await getMeOverview();
  const me = ov?.username
    ? {
        username: ov.username,
        className: ov.class_name ?? "",
        uploaded: formatBytes(ov.uploaded ?? 0),
      }
    : null;
  // 导航配置单源（M2）：桌面/抽屉/底 Tab「更多」共用 lib/nav-menu.ts。
  // 顶级分类（2026-10-31 资源库下拉）：无 parent 的分类作三级叶子
  const libCats = (profile.categories ?? [])
    .filter((c) => !c.parent_id)
    .map((c) => ({ id: c.id, name: c.name, icon_key: c.icon_key }));
  const { primary, groups } = buildNav({
    nav: dict.nav,
    tabbar: dict.tabbar,
    uxOpt: dict.uxOpt,
    currency,
    siteType: profile.site_type,
    modules: mod,
    dims: (k) => dims.includes(k),
    customItems,
    libraryCats: libCats,
    educationCats: profile.categories,
    educationGrades: educationGradeOptions(profile),
    educationSubjects,
  });

  // 导航命令面板数据（⌘K）：导航树 + 「常用页面」工具入口（2026-12-22：
  // 通知/会员/规则/举报等不在顶栏的页面也要搜得到）。
  const paletteSections = buildPaletteSections(
    primary,
    groups,
    dict.common.cpSectionMain,
    makeNavKeywords(dict.nav.alias),
    { group: dict.common.cpSectionUtil, items: utilityNavItems(dict, mod) },
  );

  return (
    <>
      <header className="tide-header border-b border-line">
        {/* 单行导航条：品牌（logo）居左 + 一级/更多菜单 + 主题/语言/头像弹窗居右 */}
        <div className="mx-auto flex min-h-[56px] w-full max-w-[1760px]
          items-center gap-3 px-3 py-1 md:min-h-[72px]
          md:gap-5 md:px-6 md:py-2">
          {/* 品牌标记：站点自定义 logo 优先（site_settings.site_logo），空值回落
              内置站标——与登录页品牌图同一份配置。窄屏截断与桌面端「放不下就
              收成站标」都在 BrandLink 里（M1 / 2026-12-19 的理由见该文件）。 */}
          <BrandLink
            brand={brand}
            logo={profile.site_logo?.trim() || "/brand/logo-mark.png"}
          />
          {/* mainmenu-slot：顶栏菜单的弹性槽。保底宽度写在 theme-tide.css 的
              .mainmenu-slot 规则里，理由见那里的注释。 */}
          <div className="mainmenu-slot hidden min-w-0 flex-1 lg:block">
            {/* Suspense：MainMenu 用 useSearchParams 区分带参条目（官种），
                预渲染路由要求它包在边界里。2026-10-21：<lg 不再渲染「更多 ▾」
                ——抽屉已承载全部同源入口，两者并排属于重复导航，也白占顶栏宽度。 */}
            <Suspense fallback={null}>
              <MainMenu
                items={primary}
                groups={groups}
                moreLabel={`${dict.nav.more} ▾`}
                ariaLabel={dict.nav.ariaPrimary}
              />
            </Suspense>
          </div>
          {/* IA-1（W-30 → 2026-10-31 弹窗化）：顶栏搜索按钮（放大镜），
              点开弹窗搜索。<md 也显示——弹窗形态不占顶栏宽度，
              移动端不再只靠底部 Tab 进资源库才能搜。 */}
          <div className="shrink-0">
            <GlobalSearch
              placeholder={dict.common.globalSearchPh}
              tipTorrents={dict.common.gsTorrents}
              tipTopics={dict.common.gsTopics}
              tipEmpty={dict.common.gsEmpty}
              tipMore={dict.common.gsMore}
              tipSearching={dict.common.gsSearching}
              tipError={dict.common.gsError}
              retryLabel={dict.common.gsRetry}
              searchLabel={dict.common.gsOpen}
              goRequest={mod("requests") ? dict.common.gsGoRequest : undefined}
              goFullSearch={dict.common.gsFullSearch}
              quickNavLabel={dict.common.cpOpen}
              forumsEnabled={mod("forums")}
            />
          </div>
          {/* ⌘K 导航命令面板（2026-12-12）：与放大镜内容搜索分工，纯本地跳转 */}
          <CommandPalette
            sections={paletteSections}
            openLabel={dict.common.cpOpen}
            placeholder={dict.common.cpPlaceholder}
            emptyText={dict.common.cpEmpty}
            hintNavigate={dict.common.cpNavigate}
            hintOpen={dict.common.cpOpenHint}
            hintClose={dict.common.cpClose}
            triggerHint={dict.common.cpTriggerHint}
            triggerHintMac={dict.common.cpTriggerHintMac}
          />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {/* 移动/平板汉堡（<lg）：抽屉与桌面同源配置；摘要行回落游客。
                2026-10-19 平板收敛：768–1023 也收进抽屉（实测该宽度段
                一级 5 项竖排 5 行、顶栏 259px），lg+ 才恢复桌面平铺。 */}
            <div className="lg:hidden">
              <MobileNavShell
                primary={primary}
                groups={groups}
                summary={me}
                locale={locale}
                localeSwitcherEnabled={
                  profile.locale_switcher_enabled !== "no"
                }
              />
            </div>
            {/* 主题切换 <md 收进汉堡抽屉：280px 折叠屏外屏态右工具区
                （汉堡+主题+头像）会挤出横向滚动 */}
            <div className="hidden md:flex items-center gap-2">
              <ThemeToggle label={dict.common.themeToggle} />
              <DensityToggle />
            </div>
            {/* 语言切换器：site_settings.locale_switcher_enabled=no 隐藏。
                M2：<md 隐藏——右工具区在 375px 超宽 ~39px；2026-12-22 起
                已移入汉堡抽屉底部与主题切换并列（此前注释称页脚可达，但
                页脚卡片手机端整块隐藏，实际只能去 /my 设置里改）。 */}
            {profile.locale_switcher_enabled !== "no" && (
              <div className="hidden md:block">
                <LocaleSwitcher current={locale} />
              </div>
            )}
            {/* 0427 考核进度胶囊（同类站 UI 对标采纳③）：onboard/periodic
                考核进行中时常驻；无考核不渲染。md+ 显示，窄屏收抽屉摘要。
                exams 模块关闭时 /me/exams 回 4101，挂载了就是每页一次
                必然失败的请求——与导航同一把模块闸。 */}
            {mod("exams") && <ExamCapsule />}
            {/* 员工待办常驻指示器（IA v2.7）：数据来自 UserMenu 那条 SSE 的
                staff 字段，所以必须挂在 UserMenu 旁边、同屏渲染；无待办或
                非员工时返回 null，顶栏不多东西。 */}
            <StaffDutyBadge />
            {/* 头像弹窗（0147）：点击头像展开用户下拉（摘要/数据/快捷/信箱） */}
            <UserMenu
              loginLabel={dict.common.login}
              initialUsername={me?.username}
              mods={profile.modules}
              chipOn={profile.topbar_spark_chip === true}
            />
          </div>
        </div>
      </header>
      {/* 自定义菜单（location=topbar）已在上方替换主菜单一级项，无独立行 */}
    </>
  );
}

/** 移动/平板底部 5 Tab（Seedlight §3）：首页/发现/发布（极光凸起）/消息/我的。
 *  2026-10-19 平板对齐手机：<lg（含 768–1023 平板）同样显示——顶栏一级
 *  已收进汉堡抽屉，底部 Tab 提供高频四口，与手机完全同构。 */
export async function MobileTabBar() {
  const { dict } = await getDict();
  const profile = await getSiteProfile();
  const mod = (k: string) => profile.modules[k] !== false;
  const tabs = [
    {
      href: "/",
      label: dict.tabbar.home,
      icon: <Icon name="home" size={23} />,
    },
    {
      href: "/torrents",
      label: dict.tabbar.search,
      icon: <Icon name="search" size={23} />,
    },
    {
      href: "/upload",
      label: dict.tabbar.publish,
      icon: <Icon name="plus" size={26} strokeWidth={2} />,
      center: true,
    },
    // 三审 C-3：messages 关闭则移动 TabBar 消息位替换为「我的」直连
    ...(mod("messages")
      ? [
          {
            href: "/mail",
            label: dict.nav.tabbarMessages,
            icon: <Icon name="messages" size={23} />,
          },
        ]
      : []),
    {
      href: "/my",
      label: dict.tabbar.my,
      icon: <Icon name="user" size={23} />,
    },
  ];
  return (
    <nav
      aria-label={dict.tabbar.ariaBottom}
      className="mobile-tabbar fixed inset-x-0 bottom-0 z-40 flex items-end
        border-t border-line pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {tabs.map((t) =>
        t.center ? (
          /* 中间发布：随主题切换的凸起圆钮 */
          <TabLink
            key={t.href}
            href={t.href}
            label={t.label}
            className="tab-publish flex flex-1 flex-col items-center
              justify-end text-[0.75rem] font-bold text-sub"
          >
            <span
              aria-hidden
              className="flex items-center justify-center rounded-full
                border-4 border-[var(--sc-solid)] leading-none
                text-[var(--text-on-accent)]
                shadow-[0_8px_20px_var(--accent-shadow)]"
              style={{ background: "var(--accent-surface)" }}
            >
              {t.icon}
            </span>
            {t.label}
          </TabLink>
        ) : (
          <TabLink
            key={t.href}
            href={t.href}
            label={t.label}
            className="tablink flex min-h-[44px] flex-1 flex-col items-center
              justify-center gap-0.5 py-1 text-[0.75rem] text-sub
              active:text-link"
          >
            <span
              aria-hidden
              className="tablink-ic flex items-center justify-center
                leading-none"
            >
              {t.icon}
            </span>
            {t.label}
          </TabLink>
        ),
      )}
    </nav>
  );
}
