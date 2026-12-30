"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";
import type { Home2T, HomeData } from "@/components/home-data";

/** 首页资源统计板块（从 home-sections.tsx 按域拆出，300 门禁）：
 *  30 天新增资源堆叠柱状图 + 今日/7 日均/30 日累计指标。 */

export function ResourceStatsPanel({
  series,
  t,
}: {
  series: HomeData["resource_stats"];
  t: Home2T;
}) {
  const { locale } = useI18n();
  const days = series.series;
  const max = Math.max(1, ...days.map((d) => d.total));
  const [date, setDate] = useState<string | null>(null);
  const day = days.find((d) => d.date === date) ?? days.at(-1);
  const detail = day && [
    day.date,
    `${t.statsOrdinary} ${day.ordinary}`,
    `${t.statsOfficial} ${day.official}`,
    `${t.statsTotalShort} ${day.total}`,
  ].join(" · ");
  return (
    <section className="brand-panel home-resource-stats">
      <header className="brand-panel__head">
        <h2>
          <span aria-hidden="true">▥</span> {t.statsTitle}
        </h2>
        <small>{t.statsNote}</small>
      </header>
      <div className="home-resource-stats__metrics">
        <div className="home-resource-stats__metric">
          <span>{t.statsToday}</span>
          <strong className="num">{series.today}</strong>
          <small>{t.statsAsOfNow}</small>
        </div>
        <div className="home-resource-stats__metric">
          <span>{t.statsAvg7}</span>
          <strong className="num">{series.avg7.toFixed(1)}</strong>
          <small>{t.statsExclToday}</small>
        </div>
        <div className="home-resource-stats__metric">
          <span>{t.statsTotal30}</span>
          <strong className="num">
            {series.total30.toLocaleString(locale)}
          </strong>
          <small>{t.statsResource}</small>
        </div>
        <div className="home-resource-stats__legend">
          <span>
            <i
              className="legend-swatch legend-swatch--ordinary"
              aria-hidden="true"
            />{" "}
            {t.statsOrdinary}
          </span>
          <span>
            <i
              className="legend-swatch legend-swatch--official"
              aria-hidden="true"
            />{" "}
            {t.statsOfficial}
          </span>
        </div>
      </div>
      {day && (
        <figure className="home-resource-stats__figure">
          <div className="relative focus-within:outline-2">
            <div className="home-resource-stats__chart" aria-hidden="true">
              {days.map((d) => (
                <div
                  key={d.date}
                  className={`rs-bar ${
                    d === day ? "outline outline-[var(--tone-brand)]" : ""
                  }`}
                >
                  {d.official > 0 && (
                    <i
                      className="rs-bar__official"
                      style={{ height: `${100 * d.official / max}%` }}
                    />
                  )}
                  {d.ordinary > 0 && (
                    <i
                      className="rs-bar__ordinary"
                      style={{ height: `${100 * d.ordinary / max}%` }}
                    />
                  )}
                </div>
              ))}
            </div>
            {/* 整图一个焦点：触摸拖动或方向键查看每天数据，不排 30 个微小按钮。 */}
            <input
              type="range"
              min={0}
              max={days.length - 1}
              value={days.indexOf(day)}
              aria-label={t.statsChartAria}
              aria-valuetext={detail}
              className="absolute inset-0 h-full w-full cursor-pointer
                opacity-0"
              onChange={(e) => setDate(days[e.target.valueAsNumber].date)}
              onPointerMove={(e) => {
                if (e.pointerType !== "mouse" || e.buttons) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = (e.clientX - rect.left) / rect.width;
                const index = Math.floor(ratio * days.length);
                if (days[index]) setDate(days[index].date);
              }}
            />
          </div>
          <figcaption className="mt-2 text-xs text-sub">{detail}</figcaption>
        </figure>
      )}
    </section>
  );
}
