"use client";

/**
 * 大厅运营器件拆件（2026-12-02 页签化改造：从 arcade-meta 拆出，
 * 守 .tsx 300 行门禁）。三件纯展示器件，文案全部由主壳传参——
 * 器件不直接依赖 i18n 字典，与 GameCard 的 strings 注入同款口径：
 *   ArcadeQuests  周常任务条（领取按钮走 props.onClaim 回主壳）
 *   ArcadeShelf   外观货架
 *   ArcadeChecks  门禁自检（折进 <details>，默认收起）
 */

import type { ArcadeQuest, ArcadeShelfItem, ArcadeCheck } from "../arcade-meta";

export function ArcadeQuests({
  quests,
  title,
  texts,
  busy,
  onClaim,
  claimLabel,
  claimedLabel,
  award,
}: {
  quests: { period: string; items: ArcadeQuest[] };
  title: string;
  texts: Record<string, string>;
  busy: string | null;
  onClaim: (code: string) => void;
  claimLabel: string;
  claimedLabel: string;
  award: (n: number, item?: string | null, qty?: number) => string;
}) {
  return (
    <section className="arc-sec">
      <h3>{title}</h3>
      {quests.items.map((q) => (
        <div key={q.code} className={`arc-q${q.ready ? " ready" : ""}`}>
          <div>
            <div>{texts[q.code] ?? q.code}</div>
            <div className="arc-qsub">
              {award(q.reward, q.item_name, q.item_qty)}
            </div>
            <div className="bar">
              <i
                style={{
                  width: `${Math.min(100, (q.done / q.target) * 100)}%`,
                }}
              />
            </div>
          </div>
          <span className="val">
            {q.done}/{q.target}
          </span>
          <button
            className={`arc-btn${q.ready ? " primary" : ""}`}
            disabled={!q.ready || busy === "quest:" + q.code}
            onClick={() => onClaim(q.code)}
          >
            {q.claimed ? claimedLabel : claimLabel}
          </button>
        </div>
      ))}
    </section>
  );
}

export function ArcadeShelf({
  shelf,
  currency,
  ownedLabel,
  emptyLabel,
  zeroDebtLabel,
}: {
  shelf: ArcadeShelfItem[];
  currency: string;
  ownedLabel: string;
  emptyLabel: string;
  zeroDebtLabel: string;
}) {
  return (
    <section className="arc-sec">
      <div className="arc-shelf">
        {shelf.map((g) => (
          <div key={g.id} className="arc-goods">
            {g.zero_debt && <span className="zero">{zeroDebtLabel}</span>}
            <div className="gn">{g.name}</div>
            <div className="gv">
              {Math.round(g.price).toLocaleString()} {currency}
              {g.owned ? ` · ${ownedLabel}` : ""}
            </div>
          </div>
        ))}
        {shelf.length === 0 && <div className="arc-note">{emptyLabel}</div>}
      </div>
    </section>
  );
}

export function ArcadeChecks({
  checks,
  title,
}: {
  checks: ArcadeCheck[];
  title: string;
}) {
  return (
    <details className="arc-gatebox">
      <summary>{title}</summary>
      <div className="arc-checks">
        {checks.map((c) => (
          <div key={c.name} className="arc-chk">
            <span className={`dot${c.pass === false ? " r" : ""}`} />
            <span>
              {c.name}
              {c.why && <span className="why"> · {c.why}</span>}
            </span>
          </div>
        ))}
      </div>
    </details>
  );
}
