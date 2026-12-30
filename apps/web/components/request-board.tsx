"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { dateLocale } from "@/i18n/config";
import { RequestForm } from "@/components/request-board-form";
import { RequestCardList } from "@/components/request-card-list";
import { useIsCompact } from "@/lib/hooks/use-media";
import { timeAgo } from "@/lib/time-ago";
import { RequestActions } from "@/components/request-actions";
import { SkeletonRows } from "@/components/ui/skeleton";

const SEARCH_INPUT =
  "min-h-11 rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-3 text-sm text-ink";
const FILTERS = [
  ["all", "filterAll"], ["yes", "filterYes"], ["no", "filterNo"],
  ["ing", "filterIng"], ["my", "filterMy"],
] as const;
export interface RequestRow {
  id: number; username: string | null; title: string;
  descr: string | null; bounty: number; latest_bounty: number | null;
  comments: number | null; bids: number | null; status: number;
  fulfilled_torrent_id: number | null; created_at: string;
}

/** 求种区列表（参考站 viewrequests.php）：头部 + 六筛选 + 八列表格 + 搜索。
 *  发布求种表单拆到 request-board-form.tsx。 */
export function RequestBoard({
  initialFinished,
  initialSearch,
}: {
  initialFinished: string;
  initialSearch: string;
}) {
  const { dict, locale } = useI18n();
  const t = dict.requests;
  const [finished, setFinished] = useState(initialFinished);
  const [searchDraft, setSearch] = useState(initialSearch);
  const search = useDebounced(searchDraft, 400);
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const isCompact = useIsCompact();
  const [showForm, setShowForm] = useState(false);
  const query = useRef(0);
  const load = useCallback(async (fin: string, q: string) => {
    const current = ++query.current;
    setLoading(true);
    setFailed(false);
    try {
      const params = new URLSearchParams({ finished: fin });
      if (q.trim()) params.set("search", q.trim());
      const list = await api.get<RequestRow[]>(`/api/v1/requests?${params}`);
      if (current === query.current) setRows(list);
    } catch {
      if (current !== query.current) return;
      setRows(null);
      setFailed(true);
    } finally {
      if (current === query.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(finished, search);
    const u = new URL(window.location.href);
    u.searchParams.set("finished", finished);
    if (search.trim()) u.searchParams.set("search", search.trim());
    else u.searchParams.delete("search");
    window.history.replaceState(null, "", u);
  }, [finished, search, load]);

  return (
    <div className="flex flex-col gap-3">
      <header className="request-center__header">
        <span>
          <small>{t.headSmall}</small>
          <strong>{t.title}</strong>
        </span>
      </header>

      {/* 筛选入口（首个为 primary 添加求种）+ 行尾搜索：搜索原在页底，
          2026-12-25 挪到筛选行最右，不用滚到底才能搜 */}
      <nav className="request-center__filters" aria-label={t.title}>
        <button
          type="button"
          className="request-center__filter request-center__filter--primary"
          aria-expanded={showForm}
          onClick={() => setShowForm((v) => !v)}
        >
          {t.filterNew}
        </button>
        {FILTERS.map(([key, dk]) => (
          <button
            key={key} type="button"
            className="request-center__filter"
            data-active={finished === key ? "true" : undefined}
            aria-current={finished === key ? "page" : undefined}
            onClick={() => setFinished(key)}
          >
            {t[dk]}
          </button>
        ))}
        <form
          className="request-center__search"
          onSubmit={(e) => {
            e.preventDefault();
            if (search === searchDraft) load(finished, search);
          }}
        >
          <input
            type="search"
            value={searchDraft}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.search}
            className={SEARCH_INPUT}
          />
          <button
            type="submit"
            className={`min-h-11 rounded-full bg-[var(--accent-surface-strong)]
              px-4 text-sm font-bold text-[var(--text-on-accent)]`}
            disabled={loading}
          >
            {t.search}
          </button>
        </form>
      </nav>

      {showForm && (
        <RequestForm
          initialTitle={searchDraft.trim()}
          onCreated={() => load(finished, search)}
          onCancel={() => setShowForm(false)}
        />
      )}

      {/* ZT81：窄屏卡片 / 桌面八列表 */}
      <section className="request-center__list" aria-label={t.title}>
        {failed && (
          <div className="py-8 text-center text-sm text-sub">
            <p>{dict.common.loadFailed}</p>
            <button
              type="button"
              className="mt-2 rounded-full border border-line px-3 py-1 text-xs"
              onClick={() => load(finished, search)}
            >
              {dict.common.retry}
            </button>
          </div>
        )}
        {!failed && rows === null && <SkeletonRows rows={6} />}
        {!failed && isCompact && rows !== null && rows.length > 0 && (
          <RequestCardList
            rows={rows}
            onChanged={() => load(finished, search)}
          />
        )}
        {rows?.length === 0 && (
          <p className="py-8 text-center text-sub" role="status">
            {t.empty}
            <button
              type="button"
              className="ml-2 min-h-11 text-link text-xs"
              aria-expanded={showForm}
              onClick={() => setShowForm(true)}
            >
              {search.trim() || finished !== "all" ? t.filterNew : t.emptyGo} →
            </button>
          </p>
        )}
        {!isCompact && !!rows?.length && (
          <div
            className="brand-wide-table-scroll"
            role="region"
            aria-label={dict.review.ariaScrollTable}
          >
            <table className="nexus-table request-center__table">
              <thead>
                <tr>
                  <th align="left">{t.colName}</th>
                  <th>{t.colLatestBounty}</th>
                  <th>{t.colBounty}</th>
                  <th>{t.colComments}</th>
                  <th>{t.colBids}</th>
                  <th>{t.colRequester}</th>
                  <th>{t.colTime}</th>
                  <th>{t.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="request-center__name">{r.title}</span>
                      {r.descr && (
                        <p className="request-center__descr">{r.descr}</p>
                      )}
                    </td>
                    <td className="request-center__reward num font-bold">
                      {r.latest_bounty?.toLocaleString() ?? "—"}
                    </td>
                    <td className="num">{r.bounty.toLocaleString()}</td>
                    <td className="num">{r.comments ?? "—"}</td>
                    <td className="num">{r.bids ?? "—"}</td>
                    <td className="nowrap">{r.username ?? "—"}</td>
                    <td
                      className="nowrap"
                      title={new Date(r.created_at).toLocaleString(
                        dateLocale(locale),
                      )}
                    >
                      {timeAgo(r.created_at, dict.common)}
                    </td>
                    <td>
                      <RequestActions
                        row={r}
                        onChanged={() => load(finished, search)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {!!rows?.length && (
        <span className="text-xs text-sub">1 – {rows.length}</span>
      )}
    </div>
  );
}
