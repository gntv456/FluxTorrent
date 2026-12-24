/**
 * 保种区筛选器（2026-12-24 从 page.tsx 拆出守 300 行）：折叠面板里的
 * 四个条件 + 搜索 / 重置。纯展示，状态全部来自 URL 参数。
 */

import { catPath } from "@/lib/site-profile";
import { fmt } from "@/i18n/config";
import { withParamOn } from "@/app/(main)/torrents/_parts/library-page-shell";
import { Icon } from "@/components/icons";
import type { Dict } from "@/i18n/zh-CN";

export type PreserveFilters = {
  scope?: string;
  status?: string;
  category?: string;
  keyword?: string;
};

export function PreserveFilter({
  dict,
  cats,
  filters,
  prefs,
  labels,
  filtered,
}: {
  dict: Dict;
  cats: { id: number; name: string }[];
  filters: PreserveFilters;
  prefs: Record<string, string | undefined>;
  labels: string[];
  filtered: boolean;
}) {
  return (
    <details
      className="preserve-tools"
      id="preserve-filter"
      open={filtered || undefined}
    >
      <summary className="preserve-tools__trigger">
        <span>
          <Icon name="search" size={18} />
          {dict.preserve.filterTitle}
        </span>
        <span className="preserve-tools__badges">
          {labels.slice(0, 3).map((label, i) => (
            <b key={i}>{label}</b>
          ))}
          <small>
            {labels.length
              ? fmt(dict.preserve.filtersActive, { n: labels.length })
              : dict.preserve.categoryAll}
          </small>
          <Icon name="chevronDown" size={16} />
        </span>
      </summary>
      <div className="preserve-tools__body">
        <form className="preserve-filter" action="/preserve" method="get">
          {filters.keyword && (
            <input type="hidden" name="keyword" value={filters.keyword} />
          )}
          {Object.entries(prefs).map(
            ([name, v]) =>
              v && <input key={name} type="hidden" name={name} value={v} />,
          )}
          <label>
            <span>{dict.preserve.scope}</span>
            <select name="scope" defaultValue={filters.scope ?? "all"}>
              <option value="all">{dict.preserve.scopeAll}</option>
              <option value="official">{dict.preserve.stOfficial}</option>
              <option value="general">{dict.preserve.stGeneral}</option>
            </select>
          </label>
          <label>
            <span>{dict.preserve.status}</span>
            <select
              name="status"
              defaultValue={filters.status ?? "current"}
            >
              <option value="current">{dict.preserve.statusCurrent}</option>
              <option value="active">{dict.preserve.stPreserving}</option>
              <option value="grace">{dict.preserve.stContinued}</option>
              <option value="expired">{dict.preserve.statusExpired}</option>
            </select>
          </label>
          <label>
            <span>{dict.preserve.category}</span>
            <select name="category" defaultValue={filters.category ?? "0"}>
              <option value="0">{dict.preserve.categoryAll}</option>
              {cats.map((category) => (
                <option key={category.id} value={category.id}>
                  {catPath(cats, category)}
                </option>
              ))}
            </select>
          </label>
          <label className="preserve-filter__keyword">
            <span>{dict.preserve.keyword}</span>
            <input
              key={filters.keyword ?? ""}
              type="search"
              name={filters.keyword ? undefined : "keyword"}
              defaultValue={filters.keyword ?? ""}
              maxLength={100}
              placeholder={dict.preserve.keywordPh}
              autoComplete="off"
            />
          </label>
          <div className="preserve-filter__actions">
            <button className="ui-btn ui-btn--primary" type="submit">
              <Icon name="search" size={16} />
              {dict.requests.search}
            </button>
            <a
              className="preserve-filter__reset"
              href={withParamOn("/preserve", prefs, "p", undefined)}
            >
              {dict.preserve.reset}
            </a>
          </div>
        </form>
      </div>
    </details>
  );
}
