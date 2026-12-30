"use client";

import { useEffect, useRef, useState } from "react";
import {
  FRUIT_REEL,
  symbolForLabel,
  type SlotSymbol,
} from "./slot-symbols";
import type { SlotPrize } from "./slot-machine";

/**
 * 水果机（参考图街机面板）：顶部灯排 + 中央蓝幕舞台 + 左右倍率装饰列 +
 * 底部符号赔率牌。后端仍是池抽一档，面板不做「选符号下注」——底部牌只公示
 * 各符号对应的档位倍数，主行动口在页内 CTA 行。
 * 结果在响应返回后才落灯演出（与三滚轮同纪律）。
 */
export function FruitMachine({
  prizes,
  ticket,
  resultIndex,
  busy,
  disabled,
  reduced,
  onDraw,
  onLanded,
  goLabel,
  drawingLabel,
  title,
}: {
  prizes: SlotPrize[];
  ticket: number;
  resultIndex: number | null;
  busy: boolean;
  disabled?: boolean;
  reduced: boolean;
  onDraw: () => void;
  onLanded?: () => void;
  goLabel: string;
  drawingLabel: string;
  title: string;
}) {
  const [phase, setPhase] = useState<"idle" | "spin" | "settle">("idle");
  const [lit, setLit] = useState(0);
  const [result, setResult] = useState<SlotSymbol | null>(null);
  const timers = useRef<number[]>([]);
  const lampTimer = useRef<number | null>(null);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    if (lampTimer.current !== null) {
      window.clearInterval(lampTimer.current);
      lampTimer.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  // 忙态：灯排循环跑马灯
  useEffect(() => {
    if (!busy) return;
    clearTimers();
    setResult(null);
    setPhase("spin");
    if (reduced) return;
    lampTimer.current = window.setInterval(() => {
      setLit((v) => (v + 1) % FRUIT_REEL.length);
    }, 160);
  }, [busy, reduced]);

  useEffect(() => {
    if (resultIndex === null) return;
    const prize = prizes[resultIndex];
    const sym = symbolForLabel(FRUIT_REEL, prize?.label, resultIndex);
    if (reduced) {
      setResult(sym);
      setPhase("settle");
      onLanded?.();
      return;
    }
    setPhase("settle");
    if (lampTimer.current !== null) {
      window.clearInterval(lampTimer.current);
      lampTimer.current = null;
    }
    // 中央灯窗先闪两下再落定符号
    timers.current.push(
      window.setTimeout(() => setLit(FRUIT_REEL.indexOf(sym)), 180),
    );
    timers.current.push(
      window.setTimeout(() => setResult(sym), 420),
    );
    timers.current.push(
      window.setTimeout(() => onLanded?.(), 900),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultIndex, reduced]);

  const hitPrize = resultIndex !== null ? prizes[resultIndex] : undefined;
  const mult = hitPrize
    ? ((hitPrize.value ?? hitPrize.payout * ticket) / ticket) || 0
    : 0;

  // 外圈 16 格灯牌（5×5 网格环道），中央 3×3 留给荧光主窗
  const ringPos: [number, number][] = [
    [1, 1], [1, 2], [1, 3], [1, 4], [1, 5],
    [2, 5], [3, 5], [4, 5],
    [5, 5], [5, 4], [5, 3], [5, 2], [5, 1],
    [4, 1], [3, 1], [2, 1],
  ];
  const ringSyms = ringPos.map(
    (_, i) => FRUIT_REEL[i % FRUIT_REEL.length],
  );

  return (
    <div className="fruit-rig pro-fruit">
      <button
        type="button"
        onClick={onDraw}
        disabled={busy || disabled}
        aria-label={`${goLabel} · ${ticket}`}
        className={`fruit-body pro-fruit-cab${
          phase === "spin" ? " running" : ""
        }`}
        style={{ cursor: busy || disabled ? "not-allowed" : "pointer" }}
      >
        <div className="pro-fruit-grid" aria-hidden>
          {ringSyms.map((s, i) => {
            const on = phase === "spin" &&
              (i % FRUIT_REEL.length) === lit;
            const hit = result?.id === s.id && phase === "settle";
            const [gr, gc] = ringPos[i];
            return (
              <span
                key={i}
                style={{ gridRow: gr, gridColumn: gc }}
                className={`pro-fl${on ? " on" : ""}${hit ? " hit" : ""}`}
              >
                <span className="pro-fl-ic">
                  {s.glyph ?? s.icon}
                </span>
              </span>
            );
          })}
          <div className="pro-fruit-core">
            <div className="pro-fruit-marqueetitle">{title}</div>
            <div className="fruit-window pro-fruit-win">
              {result ? (
                <>
                  <span className="pro-fruit-big">{result.icon}</span>
                  <span className="pro-fruit-name">{hitPrize?.label}</span>
                </>
              ) : (
                <span className="pro-fruit-wait">
                  {busy ? "···" : "🍒"}
                </span>
              )}
            </div>
            <div className="pro-fruit-meter" aria-hidden>
              <span className="pro-fruit-mult num">
                {phase === "settle" && result
                  ? `×${mult.toFixed(mult % 1 ? 1 : 0)}`
                  : "READY"}
              </span>
            </div>
          </div>
        </div>

        <div className="fruit-pays pro-fruit-pays" aria-hidden>
          {prizes.slice(0, 8).map((p, i) => {
            const sym = symbolForLabel(FRUIT_REEL, p.label, i);
            const m = (p.value ?? p.payout * ticket) / (ticket || 1);
            const active = resultIndex === i && phase === "settle";
            return (
              <span
                key={i}
                className={`pro-fpay${active ? " on" : ""}`}
              >
                <span className="pro-fpay-ic">
                  {sym.glyph ?? sym.icon}
                </span>
                <span className="num pro-fpay-m">
                  {m > 0 ? `×${m.toFixed(m % 1 ? 1 : 0)}` : "—"}
                </span>
              </span>
            );
          })}
        </div>
      </button>
      <p className="pro-fruit-caption">
        {busy ? drawingLabel : goLabel}
        <span className="num"> · {ticket}</span>
      </p>
    </div>
  );
}
