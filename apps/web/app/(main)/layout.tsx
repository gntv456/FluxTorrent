import { Suspense } from "react";
import { SiteNewsBanner } from "@/components/site-news-banner";
import { Header, MobileTabBar } from "@/components/layout";
import { buildNav } from "@/lib/nav-menu";
import { getMenuItems } from "@/lib/data";
import {
  educationGradeOptions,
  getEducationSubjects, getSiteProfile, getSiteDims,
} from "@/lib/site-profile";
import { backgroundOpacity, cssBackgroundImage } from "@/lib/site-background";
import { Footer } from "@/components/footer";
import { MotionShell } from "@/components/motion";
import { ScrollButtons } from "@/components/scroll-buttons";
import { ShjAtlas } from "@/components/shj-atlas";
import { TwofaRequiredBanner } from "@/components/twofa-required-banner";
import { getMeOverview } from "@/components/session-gate";
import { formatBytes } from "@/lib/format";
import { getDict } from "@/i18n/server";
import { requireNotMaintaining } from "@/lib/maintenance";

/**
 * 站内布局：桌面顶栏 + 移动底部 Tab + 内容容器 + 页脚。
 * 认证类页面（/login /register /forgot /reset /offline）使用各自的纯净布局，不挂导航。
 * 维护模式（0462）：maintenance_mode=yes 时非 staff 302 /maintenance；
 * staff 穿透并在顶部看维护横幅（随时回后台关闭）。
 */
export default async function MainLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // 维护闸门先于一切取数（维护中非 staff 不再付四次并发请求的 RTT）
  const maintaining = await requireNotMaintaining();
  // 布局四路并发（2026-10-18 主菜单切换提速）：此前 dict→profile→dims→menu
  // 四连串行，每个导航 RSC 都白等 3 个 API RTT。getSiteProfile/getSiteDims
  // 是 React cache 同请求去重，页面侧同名调用不产生第二次请求。
  const [{ dict, currency }, profile, dims, subjects, customItems] =
    await Promise.all([
      getDict(),
      getSiteProfile().catch(() => null),
      getSiteDims(),
      getEducationSubjects(),
      getMenuItems("topbar").catch(() => []),
    ]);
  // 山海经图鉴侧栏（乙）与 Header 共用同一份 buildNav 产物；
  // getSiteProfile/getDict 是 React cache 同请求去重，无二次请求。
  const shjNav = buildNav({
    nav: dict.nav,
    tabbar: dict.tabbar,
    uxOpt: dict.uxOpt,
    currency,
    siteType: profile?.site_type,
    modules: (k) => (profile?.modules?.[k] ?? true) !== false,
    dims: (k) => dims.includes(k),
    customItems,
    educationCats: profile?.categories,
    educationGrades: educationGradeOptions(profile),
    educationSubjects: subjects,
    libraryCats: (profile?.categories ?? [])
      .filter((c) => !c.parent_id)
      .map((c) => ({ id: c.id, name: c.name, icon_key: c.icon_key })),
  });
  // 侧栏境界签用户摘要：与 Header 同一个 /me/overview；取数走 session-gate 的
  // getMeOverview（React cache 同请求去重：受限会话守卫 render 时读同一份，
  // 不发第二跳；api.get 缺省 no-store 不参与 Next fetch 记忆化）
  const shjOv = await getMeOverview();
  const shjMe = shjOv?.username
    ? {
        username: shjOv.username,
        className: shjOv.class_name ?? "",
        uploaded: formatBytes(shjOv.uploaded ?? 0),
        avatarUrl: shjOv.avatar_url ?? null,
      }
    : null;
  // 壁纸不透明度 0~1，写在内容壳上给垫层用（base.css .site-shell）。
  // 以「壁纸真的渲染了」为准：没配 URL 时即便后台存过透明度也按 0 算，
  // 否则壳会被白白垫高一层。
  const bgW = cssBackgroundImage(profile?.backgrounds?.site?.url)
    ? backgroundOpacity(profile?.backgrounds?.site?.opacity, 25) / 100
    : 0;
  // 透出上限 k（0584 site_bg_clarity）：默认 3.5% 为可读性安全值；
  // 调高垫层按同一公式变薄、底图更清晰，极端壁纸余量由站点自担。
  const bgK = backgroundOpacity(profile?.backgrounds?.site?.clarity, 3.5) / 100;
  return (
    <>
      {/* 站点背景图（0445）：固定底层（z=0），内容壳 z=10 压在上面；
          空 URL 不渲染。负 z-index 会被 body 的不透明底盖住，所以用 0/10 分层。
          透明度另以 --bg-w 写在内容壳上：壳垫按它自适应（base.css .site-shell），
          任何透明度下透过壳的壁纸量都不超过安全值，壳内文字始终可读。 */}
      {(() => {
        const bg = cssBackgroundImage(profile?.backgrounds?.site?.url);
        if (!bg) return null;
        return (
          <div
            className="site-backdrop"
            aria-hidden
            style={{ backgroundImage: bg, opacity: bgW }}
          />
        );
      })()}
      {/* 山海经图鉴侧栏：仅 [data-theme="shanhaijing"] 下显示（其余主题
          display:none 零影响）；fixed 定位，DOM 序在内容前保证 Tab 先导航。
          默认渲染不增请求（nav 数据与本布局同源、摘要与 Header 请求记忆化去重） */}
      <Suspense fallback={null}>
        <ShjAtlas
          primary={shjNav.primary}
          groups={shjNav.groups}
          summary={shjMe}
          brand={profile?.brand || dict.common.brand}
        />
      </Suspense>
      {/* --bg-w = 壁纸透明度（0~1）；没有壁纸时为 0，壳垫为 0、壳保持透明 */}
      <div
        className="site-shell"
        style={{ "--bg-w": bgW, "--bg-k": bgK } as React.CSSProperties}
      >
        {/* 维护横幅（0462）：只有 staff 会走到这里（非 staff 已被闸门
            302 走）——提醒「站现在对外是维护态」，别当普通通知弹 */}
        {maintaining ? (
          <div
            role="status"
            className="border-b border-[var(--warning-border)]
              bg-[var(--warning-soft)] px-4 py-2 text-center
              text-sm text-[var(--warning-text)]"
          >
            {dict.maintenance.banner}
          </div>
        ) : null}
        {/* V-08 受限会话横幅：高危权限账号未开两步验证时，除自救路径外
            接口全部 400 —— 在页顶说明原因并给出前往安全设置的出口 */}
        {shjOv?.twofa_restricted ? (
          <TwofaRequiredBanner t={dict.security2fa} />
        ) : null}
        {!shjOv?.twofa_restricted && <SiteNewsBanner />}
        <Header />
        {/* 动效壳（P4）：无 DOM 输出，只做顶栏吸顶态 + 滚动进场（渐进增强，不隐藏 SSR 内容） */}
        <MotionShell />
        {/* 2026-10-19 平板对齐手机：M4 细侧栏（tsidebar）退役——平板区间
            改由底部 5 Tab + 顶栏汉堡抽屉承担导航（与手机同构），
            侧栏让出内容宽度。桌面 ≥lg 仍是顶栏平铺。 */}
        {/* 内容容器与页头/页脚同宽（1760）：此前内容 1280、页头页脚 1536，
            1920 屏上内容比页头页脚窄一截（2026-10-20 用户口径）；2026-11-02
            桌面端再放宽 1536→1760——更接近整页宽度，2560+ 屏仍留边不贴边。
            底部留白 96→0（2026-12-13 两步）：桌面没有底部菜单。原先 96 与页脚
            自带的上外边距 40 叠成 136px 空档，内容短的页（契约/关于/空态）整块
            露出来；第一步只收到 32 仍嫌空——内容到页脚的间隔由页脚的 mt 一处
            给出即可，这里不再叠一层。
            这段留白不负责给右下角悬浮钮让位——它固定在视口上，滚到最底时
            压到的是页脚末行，取决于页脚自身的底部留白（footer.tsx），与这里
            无关。手机端的留白另由 ui.css 的 --tabbar-safe 规则给出。 */}
        <div className="flex">
          <main
            id="main-content"
            className="mx-auto min-w-0 w-full max-w-[1760px] flex-1 px-4
              pt-6 md:px-6"
          >
            {children}
          </main>
        </div>
        <Footer />
        {/* 右下角「至顶端 / 至底端」：滚动超过 240px 出现，移动端抬离底部 TabBar */}
        <ScrollButtons />
        <MobileTabBar />
      </div>
    </>
  );
}
