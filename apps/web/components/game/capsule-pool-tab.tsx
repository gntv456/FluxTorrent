"use client";

import { useI18n } from "@/i18n/client";
import { GameRules } from "@/components/game/game-rules";
import {
  BLANK_SYMBOL,
  FRUIT_REEL,
  SLOT_REEL,
  symbolForLabel,
} from "./slot-symbols";
import type { SlotPrize } from "@/components/game/slot-machine";

/** 老虎机 / 水果机侧栏「奖池」明细表（2026-12-27 专业化改造）。
 *  旧版是彩色概率 chip 云 + 扭蛋 R/SR/SSR 占比条 + 集卡进度，把倍率机台
 *  混成了扭蛋心智。现改为逐行对齐的「符号 · 档位 · 概率条 · 倍率」表，
 *  全部数值来自后端下发奖池（value / payout / weight_permille）。 */
export function CapsulePoolTab({
  game,
  prizes,
  ticket,
}: {
  game: "slot" | "fruit";
  prizes: SlotPrize[];
  ticket: number;
  /** 兼容旧调用签名：图鉴数据不再以 SSR/SR 稀有度条干扰倍率表 */
  collect?: {
    tiers: { tier: string; got: number; total: number; hits: number }[];
  } | null;
  collectLabel?: string;
}) {
  const { currency } = useI18n();
  const reel = game === "slot" ? SLOT_REEL : FRUIT_REEL;
  const totalW =
    prizes.reduce((acc, p) => acc + (p.weight_permille || 0), 0) || 1;

  return (
    <div className="pro-pool">
      <ul className="pro-pool-list">
        {prizes.map((p, i) => {
          const pct = ((p.weight_permille || 0) / totalW) * 100;
          const v = p.value ?? p.payout * ticket;
          const m = ticket > 0 ? v / ticket : 0;
          const isItem = p.kind === "item";
          const raw = symbolForLabel(reel, p.label, i);
          const isMagic = !isItem && p.label.includes(currency);
          const sym = m <= 0 && !isItem
            ? BLANK_SYMBOL
            : isMagic
              ? null
              : raw;
          return (
            <li key={i} className="pro-pool-row">
              <span className="pro-pool-ic" aria-hidden>
                {sym === null ? (
                  <i className="pro-pool-gem" />
                ) : sym.glyph ? (
                  <b style={{ color: sym.tone }}>{sym.glyph}</b>
                ) : (
                  (p.icon ?? sym.icon)
                )}
              </span>
              <div className="pro-pool-main">
                <div className="pro-pool-t">
                  <span className="pro-pool-name">{p.label}</span>
                  <b className="num pro-pool-pct">{pct.toFixed(1)}%</b>
                </div>
                <div className="pro-pool-track" aria-hidden>
                  <i style={{ width: `${Math.max(1.5, pct)}%` }} />
                </div>
              </div>
              <span
                className={`num pro-pool-mult${
                  m >= 10 ? " top" : m > 1 ? " win" : ""
                }`}
              >
                {isItem ? `×${p.qty ?? 1}` : m > 0 ? `${m}x` : "—"}
              </span>
            </li>
          );
        })}
      </ul>
      <GameRules game={game} />
    </div>
  );
}
