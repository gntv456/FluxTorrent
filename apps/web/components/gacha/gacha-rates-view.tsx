"use client";

/**
 * 概率公示视图拆件（gacha-stage 行数门）：阶梯轴 + 掉落构成双列表 +
 * 规则/兑换卡 + 口径脚注，整块自 gacha-stage v-rates 平移而来。
 * starsOf/dupeOf 由父级传入（依赖 cards/rarities 闭包，本件保持纯展示）。
 */
import type { ReactNode } from "react";
import type { StageCopy } from "@/i18n/gacha-stage/stage-copy";
import { fill } from "@/i18n/gacha-stage/stage-copy";
import { Icon } from "@/components/gacha/gacha-icons";
import { RuleStep } from "@/components/gacha/gacha-astro";
import { pct, rarVar } from "@/components/gacha/gacha-astro";
import type {
  StageBanner,
  StageRates,
} from "@/components/gacha/stage-types";

export function RatesView({
  t,
  banner,
  rates,
  hard,
  soft,
  pity,
  hardLeft,
  litTotal,
  ratesLoading,
  starsOf,
  dupeOf,
  ruleSteps,
  exchangeSteps,
  setModal,
}: {
  t: StageCopy;
  banner: StageBanner | undefined;
  rates: StageRates | null;
  hard: number;
  soft: number;
  pity: number;
  hardLeft: number;
  litTotal: number;
  ratesLoading: boolean;
  starsOf: (r?: string | null) => number;
  dupeOf: (r: string) => number;
  ruleSteps: ReactNode;
  exchangeSteps: ReactNode;
  setModal: (m: "rateSpec") => void;
}) {
  return (
    <div className="view v-rates">
      <div className="alb-head" style={{ marginBottom: 18 }}>
        <div className="alb-t">
          <em>Disclosure</em>
          <h2>{t.rates}</h2>
          <p>{t.ratesSub.replace("{id}", String(banner?.id ?? 0))}</p>
        </div>
        <div className="alb-stats">
          <div className="alb-stat">
            <b>{hard}</b>
            <span>{t.hardCap}</span>
          </div>
          <div className="alb-stat">
            <b>{soft}</b>
            <span>{t.softStart}</span>
          </div>
        </div>
      </div>

      <div className="rate-ladder">
        <div className="rl-head">
          <b>{t.ladder}</b>
          <span>{fill(t.ladderNow, { n: pity, m: hardLeft })}</span>
        </div>
        <div className="rl-track" aria-hidden="true">
          <span
            className="rl-fill"
            style={{ width: `${Math.min(100, (pity / hard) * 100)}%` }}
          />
          <span
            className="rl-now"
            style={{ left: `${Math.min(98, (pity / hard) * 100)}%` }}
          >
            {pity}
          </span>
        </div>
        <div className="rl-axis">
          <span>0</span>
          <span>
            {soft} · {t.softStart}
          </span>
          <span>
            {hard} · {t.hardCap}
          </span>
        </div>
      </div>
      <div className="rate-wrap">
        <div className="rate-main">
          <div className="rate-head">
            <h3>
              {banner?.name ?? ""} · {t.dropTitle}
            </h3>
            <span>
              {ratesLoading
                ? t.loadFailed
                : `${litTotal} 张 · 单抽 ${
                    banner?.ticketCost ?? 25
                  } ${t.tickets}`}
            </span>
          </div>
          <table className="rate-table">
            <colgroup>
              <col style={{ width: "16%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "34%" }} />
              <col style={{ width: "18%" }} />
              <col style={{ width: "18%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>{t.thRarity}</th>
                <th>{t.thStars}</th>
                <th>{t.thComp}</th>
                <th>{t.thBase}</th>
                <th>{t.thShards}</th>
              </tr>
            </thead>
            <tbody>
              {(rates?.rows ?? [])
                .filter((r) => r.type === "card")
                .map((r) => (
                  <tr key={r.r}>
                    <td>
                      <b
                        style={{
                          color: rarVar(r.r),
                        }}
                      >
                        {r.r}
                      </b>
                    </td>
                    <td className="num">{starsOf(r.r)} ★</td>
                    <td>
                      <div className="num">{pct(r.comp)}</div>
                      <div className="rate-bar">
                        <i
                          style={{
                            width: `${Math.min(100, r.comp * 100)}%`,
                            background: rarVar(r.r),
                          }}
                        />
                      </div>
                    </td>
                    <td className="num">{pct(r.base)}</td>
                    <td className="num">{dupeOf(r.r) || "—"}</td>
                  </tr>
                ))}
              {(rates?.rows ?? [])
                .filter((r) => r.type !== "card")
                .map((r) => (
                  <tr key={`x-${r.r}`}>
                    <td>
                      <b style={{ color: "var(--t3)" }}>{r.r}</b>
                    </td>
                    <td className="num">—</td>
                    <td>
                      <div className="num">{pct(r.comp)}</div>
                    </td>
                    <td className="num">{pct(r.base)}</td>
                    <td className="num">{r.shards || "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <div className="rate-note">
            <p className="note-line">{t.rateNote}</p>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setModal("rateSpec")}
            >
              {t.specBtn}
              <Icon name="arrow" size={11} />
            </button>
          </div>
        </div>
        <div className="rate-side">
          <div className="rule-card">
            <h4>{t.poolRules}</h4>
            {ruleSteps}
          </div>
          <div className="rule-card">
            <h4>{t.exchangeRule}</h4>
            {exchangeSteps}
          </div>
        </div>
      </div>

      <div className="rate-foot">
        <span>GET /api/v1/gacha/banner/{banner?.id ?? 0}/rates</span>
        <span>{rates?.banner.key ?? ""}</span>
      </div>
    </div>
  );
}
