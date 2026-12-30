import Link from "next/link";
import { api } from "@/lib/api-client";
import { fmt } from "@/i18n/config";
import { getDict } from "@/i18n/server";
import { getSiteProfile } from "@/lib/site-profile";
import { requireModule } from "@/components/module-gate";
import { fmtMult, scratchPoolText, type ScratchPrize } from "@/lib/games";
import { GAMES, type GameEntry, type GameGroup } from "@/lib/games-registry";
import {
  ArcadeMeta,
  type ArcadeMeta as ArcadeMetaData,
} from "@/components/arcade/arcade-meta";
import { GameCard } from "./_parts/game-card";

interface PickView {
  ticket: number;
  prizes: { payout: number; value?: number }[];
}

interface HallOverview {
  scratch?: { ticket?: number; prizes: ScratchPrize[] };
  mole?: PickView;
  bigsmall?: { win_mult: number };
  farm?: { unit?: number; prizes?: { payout: number; value?: number }[] };
  capsule?: PickView;
  fruit?: PickView;
  wheel?: PickView;
  fishing?: PickView;
  /** 后端下发的大厅清单（arcade_games）；空则用前端注册表兜底 */
  registry?: RegRow[];
  /** 逐游戏等级门槛（0490）：key 与注册表一致；缺 0 = 不限 */
  minclass?: Record<string, number>;
}

/** 后端清单行：展示字段，与 lib/games-registry 的 GameEntry 一一对应 */
interface RegRow {
  key: string;
  title_key: string;
  icon: string;
  href: string;
  tone: string;
  grp: string;
  module: string;
  badge: string;
  hot: boolean;
}

function toEntry(r: RegRow): GameEntry {
  return {
    key: r.key,
    href: r.href,
    icon: r.icon,
    tone: r.tone as GameEntry["tone"],
    group: r.grp as GameEntry["group"],
    module: r.module || undefined,
    live: true, // 查询已过滤 enabled
    badge: (r.badge || undefined) as GameEntry["badge"],
    hot: r.hot,
  };
}

/**
 * 娱乐屋大厅：只做「选哪个玩」，不在这里直接下注 ——
 * 降低误触与冲动下注，也让每个玩法有自己的舞台（专注页）。
 *
 * 卡片来自 `lib/games-registry`（单一来源）：新增玩法零改动本页。
 */
export default async function GamesPage() {
  // U1 模块页守卫：关闭时渲染统一空态
  const gate = await requireModule("games");
  if (gate) return gate;

  // 加速批四期：四数据源并发挂起（此前三段串行尾延相加，TTFB=最慢一段）
  const [{ dict, currency }, profile, [ov, me], arcadeMeta] =
    await Promise.all([
      getDict(),
      getSiteProfile(),
      Promise.all([
        api.get<HallOverview>("/api/v1/games").catch(() => null),
        api.get<{ class_id: number }>("/api/v1/me").catch(() => null),
      ]),
      api.get<ArcadeMetaData>("/api/v1/games/arcade-meta").catch(() => null),
    ]);
  // 模块开关口径与 requireModule / 页脚一致：缺键视为开
  const mod = (k: string) => profile.modules[k] !== false;
  const myClass = me?.class_id ?? null;
  const lockedAt = (e: GameEntry): number => {
    // 门槛键以后端概览字段为准：老虎机复用旧 capsule 池键
    const mcKey = e.badge ?? e.key;
    const mc = ov?.minclass?.[mcKey];
    return mc && myClass !== null && myClass < mc ? mc : 0;
  };

  /** 角标要的是「最高等值」而不是「最高魔力倍数」：0245 之后物品位 payout 恒为 0，
   *  按 payout 排会把 120 倍等值的免考核卡整个漏掉。三个玩法同一把尺，只留一份算法。 */
  const topOf = (
    prizes: { payout: number; value?: number }[] | undefined,
    tk: number,
    none: number,
  ) =>
    prizes?.length
      ? Math.max(...prizes.map((p) => (p.value ?? p.payout * tk) / tk))
      : none;
  const scratchTop = topOf(ov?.scratch?.prizes, ov?.scratch?.ticket ?? 1, 10);
  const moleTop = topOf(ov?.mole?.prizes, ov?.mole?.ticket ?? 100, 3);
  const capsuleTop = topOf(ov?.capsule?.prizes, ov?.capsule?.ticket ?? 100, 0);
  const fruitTop = topOf(ov?.fruit?.prizes, ov?.fruit?.ticket ?? 100, 0);
  const wheelTop = topOf(ov?.wheel?.prizes, ov?.wheel?.ticket ?? 100, 0);
  const fishingTop = topOf(ov?.fishing?.prizes, ov?.fishing?.ticket ?? 100, 0);
  const farmTop = topOf(ov?.farm?.prizes, ov?.farm?.unit ?? 1, 0);
  const winMult = ov?.bigsmall?.win_mult ?? 1.9;

  /** 卡面角标：取自后端下发的真实赔率/奖池，不在前端写死。 */
  const badgeOf = (e: GameEntry): string | null => {
    switch (e.badge) {
      case "bigsmall":
        return dict.games.bigsmall.winMult.replace("{n}", fmtMult(winMult));
      case "scratch":
        return `${fmtMult(scratchTop)}x`;
      case "jgg":
      case "mole":
        return `${fmtMult(moleTop)}x`;
      case "capsule":
        return capsuleTop > 0 ? `${fmtMult(capsuleTop)}x` : null;
      case "fruit":
        return fruitTop > 0 ? `${fmtMult(fruitTop)}x` : null;
      case "wheel":
        return wheelTop > 0 ? `${fmtMult(wheelTop)}x` : null;
      case "fishing":
        return fishingTop > 0 ? `${fmtMult(fishingTop)}x` : null;
      case "farm":
        return farmTop > 0 ? `${fmtMult(farmTop)}x` : dict.games.hallSlow;
      default:
        return null;
    }
  };
  type Card = { title: string; sub: string };
  const cards = dict.games.cards as Record<string, Card>;
  // 卡片副标题里的 {magic} 占位符按站点货币名替换
  const subOf = (e: GameEntry) =>
    (cards[e.key]?.sub ?? "").replace("{magic}", currency);

  // 清单来源：DB 优先（站长可调序/隐藏），空则用前端注册表兜底
  const regRows = ov?.registry ?? [];
  const list: GameEntry[] = regRows.length > 0 ? regRows.map(toEntry) : GAMES;
  const visible = list.filter((e) => mod(e.module ?? "games"));
  const liveCount = visible.filter((e) => e.live).length;
  const groups: { key: GameGroup; label: string }[] = [
    { key: "instant", label: dict.games.hall.groupInstant },
    { key: "session", label: dict.games.hall.groupSession },
  ];

  return (
    <div className="pro-hall flex flex-col gap-5">
      <section className="gc-hero">
        <div className="gc-hero-main">
          <div className="pg-eyebrow">{dict.games.hall.hTag}</div>
          <h1 className="font-display">{dict.games.hall.hTitle}</h1>
          <p className="gc-hero-sub">
            {dict.games.hall.hSub.replace("{magic}", currency)}
          </p>
          {/* 样图①的「立即领取」在站点语境=每日签到（发魔力+抽卡券）。
              大厅是 RSC：直接跳首页签到卡，而不是落到只读流水页 */}
          <Link href="/#attendance" className="gc-hero-cta">
            {dict.games.hall.hCta} <i aria-hidden>→</i>
          </Link>
        </div>
        <div className="gc-hero-stat">
          <b className="num">{liveCount}</b>
          <span>
            {dict.games.hall.count.replace("{n}", String(visible.length))}
          </span>
        </div>
        <span className="gc-hero-orb" aria-hidden />
      </section>

      {groups.map((g) => {
        const items = visible.filter((e) => e.group === g.key);
        if (!items.length) return null;
        return (
          <section key={g.key} className="flex flex-col gap-3">
            <div className="gc-group-hd">
              <h2>{g.label}</h2>
              <span className="gc-group-line" aria-hidden />
              <span className="gc-group-n">{items.length}</span>
            </div>
            <div className="gc-grid">
              {items.map((e) => (
                <GameCard
                  key={e.key}
                  e={e}
                  badge={badgeOf(e)}
                  locked={lockedAt(e)}
                  title={(cards[e.key]?.title ?? e.key).replace(
                    "{magic}",
                    currency,
                  )}
                  sub={subOf(e)}
                  strings={{
                    hot: dict.games.hall.hot,
                    soon: dict.games.hall.soon,
                    play: dict.games.hall.play,
                    locked: dict.games.hall.locked,
                  }}
                />
              ))}
            </div>
          </section>
        );
      })}


      {arcadeMeta && <ArcadeMeta initial={arcadeMeta} />}

      <footer className={
        "flex flex-col gap-2.5 border-t border-[var(--border-soft)] pt-4"
      }>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/games/odds" className="pro-hall-link">
            {dict.games.odds.title} →
          </Link>
          <Link href="/games/fun" className="pro-hall-link">
            {dict.games.hall.funBoxEntry} →
          </Link>
          <Link href="/games/leaderboard" className="pro-hall-link">
            {dict.games.hall.lbEntry} →
          </Link>
          <Link href="/games/career" className="pro-hall-link">
            {dict.games.careerTitle} →
          </Link>
        </div>
        <p className="text-xs text-sub">
          {scratchPoolText(ov?.scratch?.prizes, "") || dict.games.hallHint}
        </p>
      </footer>
    </div>
  );
}
