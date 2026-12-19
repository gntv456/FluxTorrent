"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { useDebounced } from "@/lib/hooks/use-debounced";
import { dateLocale } from "@/i18n/config";
import { RequestForm } from "@/components/request-board-form";
import { RequestCardList } from "@/components/request-card-list";
import { useIsCompact } from "@/lib/hooks/use-media";
import { timeAgo } from "@/lib/time-ago";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { SkeletonRows } from "@/components/ui/skeleton";

// 应求对话框输入框/行内小按钮（抽出防 JSX 行超 80 列）
const TID_INPUT =
  "min-h-11 rounded-[var(--r-sm)] border border-line " +
  "bg-[var(--surface-card)] px-3 text-sm text-ink";
const FILTERS = [
  ["all", "filterAll"], ["yes", "filterYes"], ["no", "filterNo"],
  ["ing", "filterIng"], ["my", "filterMy"],
] as const;
const ROW_BTN =
  "min-h-11 rounded-full border border-line px-2 " +
  "text-xs font-bold text-sky-deep";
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
  const { dict, locale, currency } = useI18n();
  const t = dict.requests;
  const [finished, setFinished] = useState(initialFinished);
  const [searchDraft, setSearch] = useState(initialSearch);
  const search = useDebounced(searchDraft, 400);
  const [rows, setRows] = useState<RequestRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  // ZT81（2026-10-02）：三态显式化——原先 catch 里 `setRows([])` 把「服务挂了」
  // 伪装成「暂无数据」，用户反复筛选无果、也无法自助重试。
  const [failed, setFailed] = useState(false);
  const isCompact = useIsCompact();
  // 发布求种表单（此前整站无 POST /requests 入口，求种业务发不出第一步）
  const [showForm, setShowForm] = useState(false);
  // A1 反馈协议：应求 prompt/alert → ConfirmDialog + toast（桌面表）
  const [askRow, setAskRow] = useState<RequestRow | null>(null);
  const [tid, setTid] = useState("");
  // 0417 加价（楼主续押/他人加价共用一口）
  const [bidRow, setBidRow] = useState<RequestRow | null>(null);
  const [bidAmount, setBidAmount] = useState("");

  function submitFulfill() {
    const r = askRow;
    if (!r) return;
    const n = parseInt(tid, 10);
    if (!Number.isFinite(n) || n <= 0) {
      toast.warn(t.fulfillInvalid);
      return;
    }
    api
      .post("/api/v1/requests/fulfill", {
        request_id: r.id,
        torrent_id: n,
      })
      .then(() => {
        toast.success(t.fulfillOk);
        setAskRow(null);
        setTid("");
        load(finished, search);
      })
      .catch((e: unknown) => {
        toast.error(
          t.fulfillFailed + (e instanceof Error ? e.message : ""),
          { requestId: e instanceof ApiError ? e.requestId : undefined });
      });
  }

  function submitBid() {
    const r = bidRow;
    if (!r) return;
    const n = parseInt(bidAmount, 10);
    if (!Number.isFinite(n) || n <= 0) {
      toast.warn(t.bidInvalid);
      return;
    }
    api
      .post<{ bounty_total?: number }>(
        `/api/v1/requests/${r.id}/bid`,
        { amount: n },
      )
      .then((d) => {
        toast.success(
          t.bidOk
            .replace("{n}", (d?.bounty_total ?? r.bounty + n).toLocaleString())
            .replaceAll("{magic}", currency),
        );
        setBidRow(null);
        setBidAmount("");
        load(finished, search);
      })
      .catch((e: unknown) => {
        toast.error(
          t.bidFailed + (e instanceof Error ? e.message : ""),
          { requestId: e instanceof ApiError ? e.requestId : undefined });
      });
  }

  const load = useCallback(async (fin: string, q: string) => {
    setLoading(true);
    setFailed(false);
    try {
      const params = new URLSearchParams({ finished: fin });
      if (q.trim()) params.set("search", q.trim());
      setRows(await api.get<RequestRow[]>(`/api/v1/requests?${params}`));
    } catch {
      setRows(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(finished, search);
    // 同步到 URL（保持旧站 ?finished= 语义）
    const u = new URL(window.location.href);
    u.searchParams.set("finished", finished);
    if (search.trim()) u.searchParams.set("search", search.trim());
    else u.searchParams.delete("search");
    window.history.replaceState(null, "", u);
  }, [finished, search, load]);

  return (
    <div className="flex flex-col gap-3">
      {/* REQUEST CENTER 头部（参考站 request-center__header 同款斜切装饰） */}
      <header className="request-center__header">
        <span>
          <small>{t.headSmall}</small>
          <strong>{t.title}</strong>
        </span>
      </header>

      {/* 六个筛选入口（第一个为 primary 添加求种） */}
      <nav className="request-center__filters" aria-label={t.title}>
        <button
          type="button"
          className="request-center__filter request-center__filter--primary"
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
      </nav>

      {showForm && (
        <RequestForm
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
        <div
          className="brand-wide-table-scroll hidden md:block"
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
                    title={new Date(r.created_at).toLocaleString(dateLocale(locale))}
                  >
                    {timeAgo(r.created_at, dict.common)}
                  </td>
                  <td>
                    {r.fulfilled_torrent_id ? (
                      <a className="request-status is-done"
                        href={`/torrent/${r.fulfilled_torrent_id}`}
                      >{t.fulfilled}</a>
                    ) : r.status === 2 ? (
                      <span className="request-status text-sub">
                        {dict.invites.expired}</span>
                    ) : (
                      <span className="flex items-center gap-1">
                        <span className="request-status is-progress">
                          {t.pending}</span>
                        <button type="button" className={ROW_BTN}
                          title={t.bidTitle}
                          onClick={() => setBidRow(r)}
                        >{t.bidBtn}</button>
                        <button type="button" className={ROW_BTN}
                          title={t.fulfillTorrentId}
                          onClick={() => setAskRow(r)}
                        >{t.fulfillBtn}</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {rows !== null && rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sub">
                    {t.empty}
                    {/* 0503：空板不自推——页头「添加求种」是弹窗态，
                        空态行内放同款按钮把冷启动闭环 */}
                    <button
                      type="button"
                      className="ml-2 text-link text-xs"
                      onClick={() => setShowForm(true)}
                    >
                      {t.emptyGo} →
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 应求对话框（桌面表入口；窄屏卡片在 RequestCardList 内自带） */}
      <ConfirmDialog
        open={askRow !== null}
        onClose={() => setAskRow(null)}
        onConfirm={submitFulfill}
        title={t.fulfillBtn}
        confirmLabel={t.fulfillBtn}
      >
        <label className="mt-2 flex flex-col gap-1 text-xs text-sub">
          {t.fulfillTorrentId}
          <input
            value={tid}
            onChange={(e) => setTid(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            placeholder="#"
            className={TID_INPUT}
          />
        </label>
      </ConfirmDialog>

      {/* 加价对话框（0417：与应求对话框同款 A1 反馈协议） */}
      <ConfirmDialog
        open={bidRow !== null}
        onClose={() => setBidRow(null)}
        onConfirm={submitBid}
        title={t.bidTitle}
        confirmLabel={t.bidBtn}
      >
        <label className="mt-2 flex flex-col gap-1 text-xs text-sub">
          {t.bidAmount.replaceAll("{magic}", currency)}
          <input
            value={bidAmount}
            onChange={(e) => setBidAmount(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            placeholder="100"
            className={TID_INPUT}
          />
        </label>
      </ConfirmDialog>

      {/* 搜索 + 分页占位（与旧站底部一致） */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-sub">1 - {rows?.length ?? 0}</span>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            load(finished, search);
          }}
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchPlaceholder}
            className={"min-h-11 rounded-[var(--r-sm)] border border-line " +
              "bg-[var(--surface-card)] px-3 text-sm"}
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
      </div>
    </div>
  );
}
