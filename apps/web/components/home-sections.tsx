"use client";

import { useEffect, useState } from "react";
import { useHomeData } from "./use-home-data";
import { HomeLatest } from "./latest-posters";
import type { LatestResources } from "@/lib/home-latest";
import type { CategoryLink } from "./home-category-guide";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { useIsCompact } from "@/lib/hooks/use-media";
import { HomeNewsModal } from "@/components/home-news-modal";
import { HomeNewsPanel } from "@/components/home-news-panel";
import { ShoutBox } from "@/components/shout-box";
import { FunBox } from "@/components/fun-box";
import { BottomSheet } from "@/components/bottom-sheet";
import { AttendanceSheet, AttendanceStrip, attOf } from "./attendance";
import { HomeCockpit, type CockpitMe } from "@/components/home-cockpit";
import { OnboardingCard } from "@/components/onboarding-card";
import { SiteDataCard } from "@/components/home-site-data";
import { ResourceStatsPanel } from "@/components/home-resource-stats";
import { LuckyDrawPanel, LinksPanel } from "@/components/home-panels";
import { MobileHomeHeader } from "@/components/mobile-home-header";
import { MobileNewsTop } from "@/components/mobile-home-news-top";
import { MobileQuickGrid } from "@/components/mobile-home-quick-grid";
import { effectiveSpan, parseHomeLayout } from "@/components/home-layout";
import type { HomeData } from "@/components/home-data";

/** 首页板块（复刻参考站 index.php）：排版驱动渲染（0089），键集单源在后端
 *  HOME_SECTIONS（guard 防漂移）；拆件史见 git。手机端单一 DOM + CSS order。 */

export function HomeSections({
  promos,
  recentViews,
  latest = null,
  categories = [],
  initialData = null,
  initialMods = {},
  me: member = null,
  brand = "",
}: {
  /** 促销条/最近浏览条节点（0542 进排版）：RSC 取好，位置由排版清单决定 */
  promos?: React.ReactNode;
  recentViews?: React.ReactNode;
  latest?: LatestResources | null;
  categories?: CategoryLink[];
  /** 首页数据（SSR 直出）：RSC 预取避免"加载中"壳；客户端仍刷新交互态 */
  initialData?: HomeData | null;
  /** 模块开关（SSR 直出）：避免首屏板块可见性抖动 */
  initialMods?: Record<string, boolean>;
  /** 个人数据（/me/overview 摘要；驾驶舱多读 username/seeding/hr） */
  me?: CockpitMe | null;
  /** 品牌名（问候语用） */
  brand?: string;
} = {}) {
  const { dict, currency } = useI18n();
  const t = dict.home2;
  const compact = useIsCompact();
  // 模块开关：缺键视为开；SSR 初值由 RSC 传入。
  const [fallbackMods, setFallbackMods] =
    useState<Record<string, boolean>>({});
  const hasMods = Object.keys(initialMods).length > 0;
  useEffect(() => {
    if (hasMods) return;
    let active = true;
    api.get<{ modules?: Record<string, boolean> }>("/api/v1/site-profile")
      .then((profile) => {
        if (active) setFallbackMods(profile.modules ?? {});
      })
      .catch(() => {});
    return () => { active = false; };
  }, [hasMods]);
  const mods = hasMods ? initialMods : fallbackMods;
  const mod = (k: string) => mods[k] !== false;
  const { data, failed, load, checkin, checkinBusy, checkinMsg, onResub, me } =
    useHomeData(initialData, member);
  const [modal, setModal] = useState<number | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const [onboardingSignal, setOnboardingSignal] = useState(0);

  const error = failed && (
    <div
      className="home-cell--span-3 order-first flex flex-wrap
                 items-center gap-3"
      role="alert"
    >
      {dict.common.loadFailed}
      <button type="button" className="ux-btn" onClick={() => void load()}>
        {dict.common.retry}
      </button>
    </div>
  );
  if (!data) return error || (
    <p className="text-sm text-sub" role="status">{dict.my.loading}</p>
  );

  // 模块关闭的板块从排版中剔除（含站长自定义 home_layout 里显式排进的）
  const layout = parseHomeLayout(
    data.home_layout,
    data.home_sections ?? [],
  ).filter((i) => {
    if (i.key === "attendance") return mod("attendance") && !!attOf(data);
    if (i.key === "latest") return mod("showcase");
    if (i.key === "news") return !!data.news?.length;
    if (i.key === "shoutbox") return mod("shoutbox");
    if (i.key === "funbox") return mod("games");
    if (i.key === "lucky_draw") {
      return mod("games") && data.lucky_draw_available !== false;
    }
    return true;
  });
  const home = data;
  const shown = (key: string) => layout.some(item => item.key === key);
  const attendance = shown("attendance") ? attOf(home) : null;
  const chatEnabled = shown("shoutbox");
  const article = shown("news") && home.news.find(item => item.id === modal);
  const announceHere = compact || !me || !shown("cockpit");
  const raw = home.home_layout?.trim();
  const custom = !!raw && !/^\[\s*\]$/.test(raw);
  const sections = home.home_sections ?? [];
  const mobileHeader = shown("cockpit") && (
    <MobileHomeHeader brand={brand} me={me}
      streak={attendance?.streak} totalDays={attendance?.total_days}
      threshold={home.ratio_watch_threshold ?? null} />
  );

  /** 单板块渲染（0089 排版）：key 与后端 HOME_SECTIONS 一一对应 */
  function renderSection(key: string): React.ReactNode {
    switch (key) {
      case "cockpit":
        // 个人驾驶舱（2026-12-03 报障收编）：此前恒渲染在排版之前站长无法
        // 排序/隐藏；引导卡（按钮触发的 reopening）伴生渲染
        return (
          <>
            {custom && mobileHeader}
            <HomeCockpit attendanceEnabled={!!attendance}
              me={me} home={home} brand={brand}
              threshold={home.ratio_watch_threshold} currency={currency}
              checkin={checkin} checkinBusy={checkinBusy}
              checkinMsg={compact || calOpen ? null : checkinMsg}
              onOpenCalendar={() => setCalOpen(true)}
              onReopenOnboarding={() => setOnboardingSignal((n) => n + 1)} />
            <OnboardingCard me={me} openSignal={onboardingSignal} />
          </>
        );
      case "promos":
        return promos ?? null;
      case "recent_views":
        return recentViews ?? null;
      case "news":
        return (
          <>
            <MobileNewsTop news={home.news} onOpen={setModal} />
            <HomeNewsPanel items={home.news} onOpen={setModal} brand={brand} />
          </>
        );
      case "attendance":
        // 桌面与手机共用同一条紧凑签到带；整月日历统一收进 AttendanceSheet
        return (
          <div id="attendance">
            <AttendanceStrip
              home={home}
              t={t}
              checkin={checkin}
              checkinBusy={checkinBusy}
              onOpenCalendar={() => setCalOpen(true)}
              variant={compact ? "mobile" : "desktop"}
              calendarLabel={dict.uxOpt.viewCalendar}
            />
            {!calOpen && checkinMsg && (
              <p
                className="attendance-msg"
                role={announceHere ? "status" : undefined}
              >
                {checkinMsg}
              </p>
            )}
          </div>
        );
      case "shoutbox":
        // 手机端这块由 CSS 隐去（内容进抽屉），窄屏停轮询
        return <ShoutBox active={!compact && !chatOpen} />;
      case "funbox":
        return <FunBox embedded />;
      case "resource_stats":
        return <ResourceStatsPanel series={home.resource_stats} t={t} />;
      case "site_data":
        return <SiteDataCard home={home} t={t} dict={dict} />;
      case "lucky_draw":
        return (
          <LuckyDrawPanel
            items={home.lucky_draw}
            title={t.luckyTitle}
            goDraw={t.goDraw}
            got={t.got}
            sparkLabel={dict.common.spark.replace("{magic}", currency)}
            empty={t.luckyEmpty}
          />
        );
      case "links":
        return (
          <LinksPanel
            links={home.friend_links}
            disclaimerTitle={t.disclaimerTitle}
            disclaimerBody={t.disclaimerBody}
            linksTitle={t.linksTitle}
            applyLink={t.applyLink}
          />
        );
      case "latest":
        return <HomeLatest initial={latest} categories={categories}
          hasApproved={(home.site_data?.torrents ?? 0) > 0} />;
      default:
        return null;
    }
  }

  // 默认布局在手机首屏置顶个人信息；站长指定顺序时跟随个人板块。
  return (
    <div className={"home-stack home-stack--custom home-stack--mobile" +
      (custom ? "" : " home-stack--default")}>
      {error}
      {!custom && mobileHeader}
      {layout.length > 0 && (
        <MobileQuickGrid
          onChat={() => setChatOpen(true)}
          mods={{ ...mods, shoutbox: chatEnabled }}
        />
      )}

      {/* ==== 排版驱动（0089）：按站长配置顺序/宽度渲染；空配置 = 默认布局 ==== */}
      {layout.map((item) => {
        const node = renderSection(item.key);
        if (!node) return null;
        return (
          <div
            key={item.key}
            id={item.key === "news" ? "news" : undefined}
            data-sec={item.key}
            className={`home-cell home-cell--span-${effectiveSpan(
              item,
              sections,
            )}`}
          >
            {node}
          </div>
        );
      })}

      {/* ==== 手机端弹层：签到日历（带万年历） / 聊天室 ==== */}
      {attendance && <AttendanceSheet
        shopEnabled={mod("shop")}
        onResub={onResub}
        open={calOpen}
        onClose={() => setCalOpen(false)}
        home={home}
        t={t}
        checkin={checkin}
        checkinBusy={checkinBusy}
        checkinMsg={checkinMsg}
      />}
      {chatEnabled && <BottomSheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        title={dict.shoutbox.title}
        closeLabel={dict.ui.closeViewer}
      >
        <ShoutBox />
      </BottomSheet>}

      {/* ==== 公告弹窗（原生 dialog + showModal 收在子组件里）==== */}
      {article && (
        <HomeNewsModal item={article} onClose={() => setModal(null)} />
      )}
    </div>
  );
}
