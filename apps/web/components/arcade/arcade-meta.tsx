"use client";

/**
 * 娱乐屋「大厅游戏表面」面板（数据由 RSC 预取后传入，SSR 直出首屏）。
 *
 * 2026-12-02 页签化改造：原先八件器件（纹章环/周常/票根册/星轨/周榜/
 * 背包/货架/公示/门禁）纵向平铺 2337px，大厅被运营内容淹没——改五页签，
 * 首屏只露纹章环概要条，其余进签内。领取按钮走 POST → router.refresh()
 * 回读真值（乐观更新留给后续优化）。
 *
 * 五签：总览(纹章+周常) / 票根册 / 星轨 / 排行·背包 / 货架·公示·门禁。
 * 周常/货架/门禁三件纯展示已拆 _parts/arc-ops.tsx 守 300 行门禁。
 */

import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import { api } from "@/lib/api-client";
import { toast } from "@/components/ui/toast";
import { Tabs, TabPanel } from "@/components/ui/tabs";
import { ArcadeFeed, type ArcadeFeedItem } from "./arcade-feed";
import { ArcadeAlbum } from "./arcade-album";
import { ArcadeBackpack, type ArcadePackData } from "./arcade-backpack";
import { ArcadeBoard, type ArcadeBoardData } from "./arcade-board";
import { ArcadeQuests, ArcadeShelf, ArcadeChecks } from "./_parts/arc-ops";

export interface ArcadeLedger {
  magic_back: number;
  det_cost: number;
  net: number;
  budget: number;
  base: number;
  pct: number;
  window_days: number;
}
export interface ArcadeQuest {
  code: string;
  done: number;
  target: number;
  claimed: boolean;
  ready: boolean;
  reward: number;
  /** 0247 起确定侧奖励可以发物品：件数与目录名一起下发，前台不再猜 */
  item_name?: string | null;
  item_qty?: number;
}
export interface ArcadeStub {
  code: string;
  name: string;
  descr: string;
  obtained: boolean;
  holders: number;
}
export interface ArcadeMilestone {
  code: string;
  need: number;
  reward: number;
  claimed: boolean;
  reached: boolean;
  ready: boolean;
  item_name?: string | null;
  item_qty?: number;
}
export interface ArcadeShelfItem {
  id: number;
  name: string;
  kind: string;
  price: number;
  owned: boolean;
  zero_debt: boolean;
}
export interface ArcadeCheck {
  name: string;
  pass: boolean | null;
  why: string;
}
export interface ArcadeMeta {
  ledger: ArcadeLedger;
  quests: { period: string; items: ArcadeQuest[] };
  stubs: { owned: number; total: number; items: ArcadeStub[] };
  season: { key: string; items: ArcadeMilestone[] };
  shelf: ArcadeShelfItem[];
  backpack: ArcadePackData;
  board: ArcadeBoardData;
  feed: ArcadeFeedItem[];
  checks: ArcadeCheck[];
}

export function ArcadeMeta({ initial }: { initial: ArcadeMeta }) {
  const { dict, locale, currency } = useI18n();
  const fmt = (n: number) => Math.round(n).toLocaleString(dateLocale(locale));
  const t = dict.games.arcade;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState("overview");

  const L = initial.ledger;
  const p = L.budget > 0 ? Math.min(1, L.det_cost / L.budget) : 0;
  const red = initial.checks.filter((c) => c.pass === false);
  const qText: Record<string, string> = {
    q_scratch: t.q_scratch,
    q_bs: t.q_bs,
    q_farm: t.q_farm,
    q_farm_fert: t.q_farm_fert,
    q_week: t.q_week,
  };
  const mText: Record<string, string> = {
    m1: t.m1,
    m2: t.m2,
    m3: t.m3,
    m4: t.m4,
  };

  async function claim(kind: "quest" | "season", code: string) {
    const key = kind + ":" + code;
    setBusy(key);
    try {
      await api.post(`/api/v1/games/arcade/${kind}/${code}/claim`, {});
      router.refresh();
    } catch (e) {
      toast.error(apiErrorMessage(dict, e));
    } finally {
      setBusy(null);
    }
  }

  // 奖励文案：魔力与物品都要说得出名字。确定侧现在能发物品了，
  // 前台只报数字的话，玩家不知道自己领到的是券还是装扮。
  const award = (n: number, item?: string | null, qty?: number) => {
    const parts: string[] = [];
    if (n > 0) parts.push(t.rewardSpark.replace("{n}", fmt(n)));
    if (item) parts.push(`+${qty ?? 1} ${item}`);
    return parts.join(" · ");
  };

  const tabs = [
    { key: "overview", label: t.tabOverview },
    { key: "album", label: t.albumTitle },
    { key: "track", label: t.trackTitle },
    { key: "rank", label: t.tabRank },
    { key: "shop", label: t.tabShop },
  ];

  return (
    <div className="arc">
      <div className="arc-hd">
        <h2>{t.title}</h2>
        <span className={`arc-gate ${red.length ? "warn" : "ok"}`}>
          {red.length
            ? t.gateBlocked.replace("{n}", String(red.length))
            : t.gateOk}
        </span>
      </div>

      {/* 纹章概要条恒露：预算环是运营面板的「健康度」一眼值 */}
      <section className="arc-crest crest-frame">
        <span className="arc-ribbon">
          {t.crestRibbon
            .replace("{s}", initial.season.key)
            .replace("{n}", String(initial.stubs.owned))
            .replace("{m}", String(initial.stubs.total))}
        </span>
        <div className="arc-crest-side">
          <div className="arc-bignum">
            {L.net >= 0 ? "+" : ""}
            {fmt(L.net)}
          </div>
          <div className="arc-qsub">{t.crestNet}</div>
        </div>
        <div
          className="arc-ring"
          style={{ "--p": p.toFixed(3) } as CSSProperties}
          title={`${(p * 100).toFixed(1)}%`}
        >
          <b>{(p * 100).toFixed(1)}%</b>
        </div>
        <div className="arc-crest-side r">
          <div className="arc-bignum">
            {fmt(L.det_cost)}
            <small> / {fmt(L.budget)}</small>
          </div>
          <div className="arc-qsub">{t.crestBudget}</div>
        </div>
      </section>

      <Tabs
        items={tabs}
        value={tab}
        onChange={setTab}
        label={t.title}
        idPrefix="arc"
      />

      {/* 总览：周常任务 + 门禁折叠（纹章环已恒露在签外） */}
      <TabPanel idPrefix="arc" tabKey="overview" hidden={tab !== "overview"}>
        <p className="arc-note">{t.crestNote.replace("{magic}", currency)}</p>
        <ArcadeQuests
          quests={initial.quests}
          title={`${t.questsTitle} ${initial.quests.period}`}
          texts={qText}
          busy={busy}
          onClaim={(code) => void claim("quest", code)}
          claimLabel={t.claim}
          claimedLabel={t.claimed}
          award={award}
        />
        <ArcadeChecks checks={initial.checks} title={t.gateTitle} />
      </TabPanel>

      {/* 票根册（拆给 arcade-album：这一件有自己的材质与「未获得怎么画」的口径） */}
      <TabPanel idPrefix="arc" tabKey="album" hidden={tab !== "album"}>
        <ArcadeAlbum stubs={initial.stubs} />
      </TabPanel>

      {/* 赛季星轨 */}
      <TabPanel idPrefix="arc" tabKey="track" hidden={tab !== "track"}>
        <section className="arc-sec">
          <h3>
            {t.trackTitle} <span className="num">{initial.season.key}</span>
          </h3>
          <div className="arc-track">
            {initial.season.items.map((m, i) => (
              <div key={m.code} className="arc-track-cell">
                {i > 0 && <span className="arc-link" />}
                <button
                  className={
                    "arc-node " +
                    (m.claimed
                      ? "reached"
                      : m.ready
                        ? "ready"
                        : m.reached
                          ? "reached"
                          : "lock")
                  }
                  disabled={!m.ready || busy === "season:" + m.code}
                  onClick={() => void claim("season", m.code)}
                  title={`${mText[m.code] ?? m.code} · ${award(
                    m.reward,
                    m.item_name,
                    m.item_qty,
                  )}`}
                >
                  {m.claimed ? "✓" : m.ready ? "★" : m.reached ? "★" : "🔒"}
                </button>
                <div className="arc-lab">
                  {mText[m.code] ?? m.code} · {m.need}
                </div>
              </div>
            ))}
          </div>
        </section>
      </TabPanel>

      {/* 排行 + 背包：周榜与「我抽到了什么」同属玩家侧账本 */}
      <TabPanel idPrefix="arc" tabKey="rank" hidden={tab !== "rank"}>
        <ArcadeBoard board={initial.board} />
        <ArcadeBackpack pack={initial.backpack} />
      </TabPanel>

      {/* 货架 + 全服公示：商店面与社交钩子同签 */}
      <TabPanel idPrefix="arc" tabKey="shop" hidden={tab !== "shop"}>
        <ArcadeShelf
          shelf={initial.shelf}
          currency={currency}
          ownedLabel={t.owned}
          emptyLabel={t.shelfEmpty}
          zeroDebtLabel={t.zeroDebt}
        />
        <ArcadeFeed items={initial.feed} />
      </TabPanel>
    </div>
  );
}
