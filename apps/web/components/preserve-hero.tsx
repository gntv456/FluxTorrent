"use client";

import type { MouseEvent } from "react";
import { Icon } from "@/components/icons";
import type { Dict } from "@/i18n/zh-CN";
import type { PreserveStats } from "@fluxtorrent/domain-types";

/** 保种状态、入口和三步流程。不把筛选后的总数当作全区保种数。 */
export function PreserveHero({
  copy,
  stats,
}: {
  copy: Dict["preserve"];
  stats: PreserveStats;
}) {
  const indicators = [
    { label: copy.stContinued, value: stats.continued, tone: "amber" },
    { label: copy.stTodayIn, value: stats.today_in, tone: "quiet", sign: "+" },
    {
      label: copy.stTodayOut,
      value: stats.today_out,
      tone: "quiet",
      sign: "−",
    },
  ];
  const revealFilters = (event: MouseEvent<HTMLAnchorElement>) => {
    const filters = document.getElementById("preserve-filter");
    if (filters instanceof HTMLDetailsElement) {
      filters.open = true;
    }
  };
  return (
    <div className="preserve-stage">
      <section className="preserve-hero" aria-labelledby="preserve-title">
        <div className="preserve-hero__intro">
          <p className="preserve-hero__eyebrow">
            <Icon name="preserve" size={16} />
            <span>{copy.eyebrow}</span>
          </p>
          <h1 id="preserve-title" className="preserve-hero__title">
            {copy.title}
          </h1>
          <p className="preserve-hero__lede">{copy.subtitle}</p>
          <nav className="preserve-actions" aria-label={copy.title}>
            <a
              href="#preserve-resources"
              className="preserve-action preserve-action--primary"
            >
              <Icon name="library" size={17} />
              {copy.listTitle}
            </a>
            <a
              href="#preserve-filter"
              className="preserve-action"
              aria-controls="preserve-filter"
              onClick={revealFilters}
            >
              <Icon name="filter" size={17} />
              {copy.filterTitle}
            </a>
          </nav>
        </div>
        <aside
          className="preserve-pulse"
          aria-labelledby="preserve-pulse-title"
        >
          <div className="preserve-pulse__head">
            <span id="preserve-pulse-title">
              <i className="preserve-status-dot" aria-hidden="true" />
              {copy.stPreserving}
            </span>
            <Icon name="preserve" size={32} />
          </div>
          <p className="preserve-pulse__count num">
            {stats.preserving.toLocaleString()}
            <small>{copy.unit}</small>
          </p>
          <p className="preserve-pulse__caption">{copy.pulseHint}</p>
          <div className="preserve-pulse__track" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => (
              <i key={n} />
            ))}
          </div>
          <dl className="preserve-pulse__grid">
            {indicators.map((item) => (
              <div key={item.label} data-tone={item.tone}>
                <dt>{item.label}</dt>
                <dd className="num">
                  {item.sign}
                  {item.value.toLocaleString()}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </section>
      <section className="preserve-flow" aria-labelledby="preserve-flow-title">
        <div className="preserve-flow__heading">
          <h2 id="preserve-flow-title">{copy.flowTitle}</h2>
          <details className="preserve-rule">
            <summary>{copy.ruleLabel}</summary>
            <p>{copy.rule}</p>
          </details>
        </div>
        <ol className="preserve-flow__steps">
          <li>
            <span className="preserve-flow__step">01</span>
            <div>
              <strong>{copy.enterStep}</strong>
              <p>{copy.enterNote}</p>
            </div>
          </li>
          <li>
            <span className="preserve-flow__step">02</span>
            <div>
              <strong>{copy.claimStep}</strong>
              <p>{copy.claimNote}</p>
            </div>
          </li>
          <li>
            <span className="preserve-flow__step">03</span>
            <div>
              <strong>{copy.leaveStep}</strong>
              <p>
                {copy.leaveNote}；{copy.graceNote}
              </p>
            </div>
          </li>
        </ol>
      </section>
    </div>
  );
}
