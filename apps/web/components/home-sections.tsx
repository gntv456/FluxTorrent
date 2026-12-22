"use client";

import { useEffect, useState } from "react";
import { withTicketNote, type CheckinResp } from "@/lib/checkin-msg";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { useIsCompact } from "@/lib/hooks/use-media";
import { HomeNewsModal } from "@/components/home-news-modal";
import { HomeNewsPanel } from "@/components/home-news-panel";
import { ShoutBox } from "@/components/shout-box";
import { FunBox } from "@/components/fun-box";
import { BottomSheet } from "@/components/bottom-sheet";
import { AttendanceSheet, AttendanceStrip } from "@/components/attendance";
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
  latest,
  initialData = null,
  initialMods = {},
  me = null,
  brand = "",
}: {
  /** 促销条/最近浏览条节点（0542 进排版）：RSC 取好，位置由排版清单决定 */
  promos?: React.ReactNode;
  recentViews?: React.ReactNode;
  /** 海报墙节点：RSC 取好数据，位置/占宽由排版清单决定 */
  latest?: React.ReactNode;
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
  const [mods, setMods] = useState<Record<string, boolean>>(initialMods);
  useEffect(() => {
    if (Object.keys(initialMods).length > 0) return;
    fetch("/api/v1/site-profile")
      .then((r) => r.json())
      .then((b: { data?: { modules?: Record<string, boolean> } }) =>
        setMods(b?.data?.modules ?? {}),
      )
      .catch(() => setMods({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mod = (k: string) => mods[k] !== false;
  // SSR：初始值来自 RSC 预取的 HomeData，首屏直出真内容
  const [data, setData] = useState<HomeData | null>(initialData);
  const [err, setErr] = useState(false);
  const [modal, setModal] = useState<number | null>(null);
  const [checkinBusy, setCheckinBusy] = useState(false);
  const [checkinMsg, setCheckinMsg] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const [onboardingSignal, setOnboardingSignal] = useState(0);

  const load = () => {
    api
      .get<HomeData>("/api/v1/home")
      .then(setData)
      // 后台刷新失败不替换首屏
      .catch(() => setErr((prev) => (data === null ? true : prev)));
  };
  useEffect(load, []);

  async function checkin() {
    if (checkinBusy) return;
    setCheckinBusy(true);
    try {
      const r = await api.post<CheckinResp>(
        "/api/v1/attendance/checkin",
      );
      const m = withTicketNote(dict.my.checkinOk
        .replace("{reward}", String(r.reward))
        .replace("{streak}", String(r.streak))
        .replace("{magic}", currency), dict.my, r);
      setCheckinMsg(m);
      // 余额走 api-client 广播；乐观更新防弱网回弹误报。
      const today = new Date(Date.now() + 8 * 3600 * 1000)
        .toISOString().slice(0, 10);
      setData((prev) => {
        if (!prev) return prev;
        const a = prev.attendance as
          | (HomeData["attendance"] & { off?: boolean })
          | undefined;
        if (!a || a.off || a.checked_today) return prev;
        return {
          ...prev,
          attendance: {
            ...a,
            checked_today: true,
            streak: r.streak,
            total_days: (a.total_days ?? 0) + 1,
            calendar: (a.calendar ?? []).map((d) =>
              d.date === today ? { ...d, done: true, reward: r.reward } : d,
            ),
          },
        };
      });
      // 后台对账刷新（失败不打扰——乐观态已在，下次进页自然校正）
      load();
    } catch {
      setCheckinMsg(t.checkinFail);
    } finally {
      setCheckinBusy(false);
    }
  }

  if (err) return <p className="text-sm text-sub">{dict.common.loadFailed}</p>;
  if (!data) return <p className="text-sm text-sub">{dict.my.loading}</p>;

  // 模块关闭的板块从排版中剔除（含站长自定义 home_layout 里显式排进的）
  const layout = parseHomeLayout(
    data.home_layout,
    data.home_sections ?? [],
  ).filter((i) => {
    if (i.key === "attendance") return mod("attendance");
    if (i.key === "shoutbox") return mod("shoutbox");
    if (i.key === "funbox" || i.key === "lucky_draw") return mod("games");
    return true;
  });
  const home = data; // 固化非空引用（闭包内 TS 判窄失效）

  /** 单板块渲染（0089 排版）：key 与后端 HOME_SECTIONS 一一对应 */
  function renderSection(key: string): React.ReactNode {
    switch (key) {
      case "cockpit":
        // 个人驾驶舱（2026-12-03 报障收编）：此前恒渲染在排版之前站长无法
        // 排序/隐藏；引导卡（按钮触发的 reopening）伴生渲染
        return (
          <>
            <HomeCockpit me={me} home={home} brand={brand}
              threshold={home.ratio_watch_threshold} currency={currency}
              checkin={checkin} checkinBusy={checkinBusy}
              checkinMsg={checkinMsg}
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
          <HomeNewsPanel
            items={home.news}
            onOpen={setModal}
            brand={brand}
          />
        );
      case "attendance":
        // 桌面与手机共用同一条紧凑签到带；整月日历统一收进 AttendanceSheet
        return (
          <div id="attendance" key="attendance-anchor">
            <AttendanceStrip
              home={home}
              t={t}
              checkin={checkin}
              checkinBusy={checkinBusy}
              onOpenCalendar={() => setCalOpen(true)}
              variant="desktop"
              calendarLabel={dict.uxOpt.viewCalendar}
            />
            {checkinMsg ? <p className="attendance-msg">{checkinMsg}</p> : null}
          </div>
        );
      case "shoutbox":
        // 手机端这块由 CSS 隐去（内容进抽屉），窄屏停轮询
        return <ShoutBox active={!compact} />;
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
        return latest ?? null; // 海报墙内容由首页 RSC 取好传入
      default:
        return null;
    }
  }

  const isCustom = home.home_layout?.trim() ? true : false;
  return (
    <div
      className={
        isCustom
          ? "home-stack home-stack--custom home-stack--mobile"
          : "home-stack home-stack--mobile"
      }
    >
      {/* ==== 手机端首屏构件（桌面由 md:hidden 隐去；次序靠 CSS order） ==== */}
      <MobileHomeHeader brand={brand} me={me}
        streak={home.attendance?.streak}
        totalDays={home.attendance?.total_days}
        threshold={home.ratio_watch_threshold ?? null}
      />
      <MobileNewsTop news={home.news} onOpen={setModal} />
      <AttendanceStrip
        home={home}
        t={t}
        checkin={checkin}
        checkinBusy={checkinBusy}
        onOpenCalendar={() => setCalOpen(true)}
      />
      <MobileQuickGrid onChat={() => setChatOpen(true)} mods={mods} />
      {/* 驾驶舱已进排版（cockpit 键）：不再恒渲染，排序/隐藏随站长配置 */}

      {/* ==== 排版驱动（0089）：按站长配置顺序/宽度渲染；空配置 = 默认布局 ==== */}
      {layout.map((item) => {
        const node = renderSection(item.key);
        if (!node) return null;
        return (
          <div
            key={item.key}
            data-sec={item.key}
            className={`home-cell home-cell--span-${effectiveSpan(
              item,
              home.home_sections ?? [],
            )}`}
          >
            {node}
          </div>
        );
      })}

      {/* ==== 手机端弹层：签到日历（带万年历） / 聊天室 ==== */}
      <AttendanceSheet
        open={calOpen}
        onClose={() => setCalOpen(false)}
        home={home}
        t={t}
        checkin={checkin}
        checkinBusy={checkinBusy}
        checkinMsg={checkinMsg}
      />
      <BottomSheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        title={dict.shoutbox.title}
      >
        <ShoutBox />
      </BottomSheet>

      {/* ==== 公告弹窗（原生 dialog + showModal 收在子组件里）==== */}
      {modal !== null && (
        <HomeNewsModal
          item={
            data.news.find((n) => n.id === modal) ?? { title: "", body: "" }
          }
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
