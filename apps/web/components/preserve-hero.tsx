/** 保种区摘要横幅（2026-12-24 列表优先 + 视觉收敛版）：
 * 保留浅芽绿渐变与主要保种数字的品牌识别，但只占一张紧凑横幅；
 * 详细流程/规则与订阅不再占首屏前的大段空间。 */

import type { ReactNode } from "react";
import type { Dict } from "@/i18n/zh-CN";
import type { PreserveStats } from "@fluxtorrent/domain-types";

export function PreserveHero({
  copy,
  stats,
  actions,
}: {
  copy: Dict["preserve"];
  stats: PreserveStats;
  /** 规则折叠入口与种源接力链接，由页面注入以保留模块开关。 */
  actions?: ReactNode;
}) {
  const secondary = [
    { label: copy.stContinued, value: stats.continued, sign: "" },
    { label: copy.stTodayIn, value: stats.today_in, sign: "+" },
    { label: copy.stTodayOut, value: stats.today_out, sign: "−" },
  ];
  return (
    <section
      className="preserve-banner"
      aria-labelledby="preserve-title"
    >
      <h1 id="preserve-title" className="preserve-banner__title">
        {copy.title}
      </h1>
      <p className="preserve-banner__sub">{copy.subtitle}</p>
      <div className="preserve-banner__primary">
        <span className="preserve-banner__primary-label">
          {copy.stPreserving}
        </span>
        <strong className="num preserve-banner__primary-value">
          {stats.preserving.toLocaleString()}
        </strong>
        <small>{copy.unit}</small>
      </div>
      <div className="preserve-banner__bottom">
        <dl className="preserve-banner__stats">
          {secondary.map((cell) => (
            <div key={cell.label}>
              <dt>{cell.label}</dt>
              <dd className="num">
                {cell.sign}{cell.value.toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
        {actions && (
          <div className="preserve-banner__actions">{actions}</div>
        )}
      </div>
    </section>
  );
}
