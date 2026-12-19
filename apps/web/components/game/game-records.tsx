"use client";

/**
 * 游戏子页批（样图 2026-10 补页）：「我的战绩 / 图鉴」整页组件。
 * 战绩走 GET /games/rounds?game=…（对局口径，一局一条）；图鉴走
 * GET /games/collection/{game}（奖池档位 × 命中次数）。两个游戏
 * （钓鱼/抽卡）有专属图鉴端点，不用本件。
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PANEL_LG } from "@/lib/ui-classes";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";

export interface RoundRow {
  game: string;
  bet: number;
  payout: number;
  /** 派彩等值：物品档是 anchor×件数，普通档等于 payout（旧服务端无此列） */
  value?: number;
  net: number;
  at: string;
}

interface CollEntry {
  label: string;
  rarity: number;
  count: number;
  mult: number;
  value?: number;
}

const RAR_TONE: Record<number, string> = {
  1: "border-[var(--border-deep)]",
  2: "border-line",
  3: "border-sky",
  4: "border-[var(--candy)]",
  5: "border-sun",
};

/** 面板形态：嵌入各游戏主页的「记录/图鉴」tab（无页面头/返回键） */
export function GameRecordsPanel({
  game,
  odds,
}: {
  game: string;
  /** 对局列表下方的概率公示入口（大转盘用：切回奖池标签） */
  odds?: { note: string; label: string; onClick: () => void };
}) {
  return <GameRecords game={game} embedded odds={odds} />;
}

export function GameRecordsPage({ game }: { game: string }) {
  return <GameRecords game={game} />;
}

function GameRecords({
  game,
  embedded = false,
  odds,
}: {
  game: string;
  embedded?: boolean;
  odds?: { note: string; label: string; onClick: () => void };
}) {
  const { dict, currency } = useI18n();
  const t = dict.games.sub;
  const [rows, setRows] = useState<RoundRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [coll, setColl] = useState<{
    got: number;
    total: number;
    entries: CollEntry[];
  } | null>(null);

  useEffect(() => {
    void api
      .get<RoundRow[] | { rows: RoundRow[] }>(
        `/api/v1/games/rounds?game=${game}&limit=50`,
      )
      .then((r) => {
        // /games/rounds 现返回 {rows, streak}；裸数组是旧容器回滚时的形状
        setRows(Array.isArray(r) ? r : (r.rows ?? []));
        setFailed(false);
      })
      // 失败若演成空记录 + 零统计，会员会以为自己的对局没入库
      .catch(() => {
        setRows([]);
        setFailed(true);
      });
    // 钓鱼的图鉴在专属端点（标准塘 + 渔汛塘合并）。通用端点只认
    // capsule(老虎机)/fruit/jgg/mole/scratch/wheel，对 fishing 回 400——旧写法让这块图鉴
    // 永远静默消失，而页面文案写的是「对局记录 + 奖档图鉴整页」。
    const collUrl =
      game === "fishing"
        ? "/api/v1/games/fishing/collection"
        : `/api/v1/games/collection/${game}`;
    void api
      .get<{
        got: number;
        total: number;
        entries?: CollEntry[];
        fishes?: CollEntry[];
      }>(collUrl)
      .then((r) =>
        setColl({
          got: r.got,
          total: r.total,
          entries: r.entries ?? r.fishes ?? [],
        }),
      )
      .catch(() => {});
  }, [game]);

  const stats = useMemo(() => {
    if (!rows) return null;
    const plays = rows.length;
    // 「中奖」按派彩等值判断：0.5x 返本和物品档都可能 net<0，但并非未中。
    const wins = rows.filter((r) => (r.value ?? r.payout) > 0).length;
    const best = rows.reduce((m, r) => Math.max(m, r.value ?? r.payout), 0);
    const net = rows.reduce((s, r) => s + r.net, 0);
    return { plays, wins, best, net };
  }, [rows]);

  // 流水键 → 路由键：老虎机后端复用旧 capsule 池键（历史流水/图鉴不断档），
  // 但页面路由是 /games/slot，返回键与标题都须落在 slot 上，否则链到已删的
  // /games/capsule（404）、标题回退成裸键名「capsule」。
  const routeKey = game === "capsule" ? "slot" : game;
  const gameTitle =
    (dict.games.cards as Record<string, { title: string }>)[routeKey]?.title ??
    game;
  const albumTitle =
    game === "fishing" ? dict.games.fishing.albumTitle : t.albumTitle;

  return (
    <div className="flex flex-col gap-4">
      {!embedded && (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/games/${routeKey}`}
            className="min-h-11 rounded-full border border-line px-3 text-xs font-bold text-sub"
          >
            ← {gameTitle}
          </Link>
          <h1 className="font-display text-2xl">{t.recordsTitle}</h1>
        </div>
      )}

      {/* 统计卡（样图②③④ 子页的统计三格） */}
      {stats && !failed && (
        <div className="sw-stat-row">
          <div className="sw-stat">
            <div className="sw-stat-lb">{t.statPlays}</div>
            <div className="sw-stat-vl num">{stats.plays}</div>
          </div>
          <div className="sw-stat">
            <div className="sw-stat-lb">{t.statWinRate}</div>
            <div className="sw-stat-vl num">
              {stats.plays > 0
                ? `${Math.round((stats.wins / stats.plays) * 100)}%`
                : "—"}
            </div>
          </div>
          <div className="sw-stat">
            <div className="sw-stat-lb">{t.statBest}</div>
            <div className="sw-stat-vl num gold">{stats.best}</div>
          </div>
          <div className="sw-stat">
            <div className="sw-stat-lb">{t.statNet}</div>
            <div className={`sw-stat-vl num ${stats.net >= 0 ? "green" : ""}`}>
              {stats.net >= 0 ? "+" : ""}
              {stats.net}
            </div>
          </div>
        </div>
      )}

      {/* 记录列表 */}
      <section className={PANEL_LG + " gr-panel"}>
        <h2 className="mb-3 font-display text-base">{t.recentTitle}</h2>
        {rows === null ? (
          <p className="text-sm text-sub">{dict.common.loading ?? "…"}</p>
        ) : failed ? (
          <p className="text-sm text-warn">{dict.common.loadFailed}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-sub">{t.empty}</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {rows.map((r, i) => (
              <div
                key={i}
                className="gr-row flex items-center gap-3 rounded-[10px] bg-[var(--surface-raised)] px-3 py-2 text-xs"
              >
                <span className="num shrink-0 text-sub">
                  {new Date(r.at).toLocaleString()}
                </span>
                <span className="ml-auto num shrink-0 text-sub">
                  {t.bet} {r.bet}
                </span>
                <span
                  className={`num w-20 shrink-0 text-right font-bold ${
                    r.net > 0
                      ? "text-[var(--success-text)]"
                      : r.net < 0
                        ? "text-[var(--danger-text)]"
                        : "text-sub"
                  }`}
                >
                  {r.net > 0 ? "+" : ""}
                  {r.net} {currency}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {odds && (
        <div className="wp-odds-bar">
          <span>{odds.note}</span>
          <button type="button" onClick={odds.onClick}>
            {odds.label}
          </button>
        </div>
      )}

      {/* 图鉴（奖池档位 × 命中）：无图鉴端点的游戏静默隐藏 */}
      {coll && coll.total > 0 && (
        <section className={PANEL_LG + " gr-panel"}>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="font-display text-base">{albumTitle}</h2>
            <span className="num text-xs text-sub">
              {t.albumGot} {coll.got}/{coll.total}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {coll.entries.map((e) => (
              <div
                key={e.label}
                className={`gr-album flex flex-col items-center gap-1 rounded-[12px] border-2 bg-[var(--surface-card)] p-2 text-center ${
                  e.count > 0
                    ? (RAR_TONE[e.rarity] ?? "border-line")
                    : "border-dashed border-[var(--border-deep)] opacity-55"
                }`}
              >
                <span className="text-xs font-bold leading-tight">
                  {e.count > 0 ? e.label : "???"}
                </span>
                <span className="num text-xs text-sub">
                  {e.mult > 0 ? `×${e.mult}` : t.itemWord} · {t.countLabel}{" "}
                  {e.count}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
