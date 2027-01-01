"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { CommandGlyph } from "./command-glyph";
import { openQuickNav } from "./command-palette-keys";
import { BusyLabel } from "@/components/ui/busy-label";
import { EmptyState } from "@/components/ui/empty-state";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { EMPTY } from "./global-search-types";
import type { Hits, TorrentHit, TopicHit } from "./global-search-types";

/**
 * 头栏全局搜索（0283 P1-6 → W-25 四态化 → 2026-10-31 按钮弹窗化）：
 * 顶栏只放一枚放大镜按钮，点开弹窗搜索（自动聚焦）——主菜单不常驻
 * 输入框，走清爽路线（站长定调）。聚合联想与四态逻辑不变：
 * 种子（/torrents/suggest）+ 论坛主题（/forums/search）双路，
 * 回车跳种子列表常规搜索；点候选项直达详情/帖子。
 *
 *  - 搜索中：BusyLabel spinner（350ms 防抖后请求在途时）；
 *  - 无结果：EmptyState compact（tipEmpty 文案 + 图标圆底）；
 *  - 请求失败：EmptyState warn + 重试按钮（重发当前词）。
 *  ESC / 点遮罩关闭；重开保留上次关键词（继续翻候选）。
 */

export function GlobalSearch({
  placeholder,
  tipTorrents,
  tipTopics,
  tipEmpty,
  tipMore,
  tipSearching,
  tipError,
  retryLabel,
  searchLabel,
  goRequest,
  goFullSearch,
  quickNavLabel,
  forumsEnabled,
}: {
  placeholder: string;
  tipTorrents: string;
  tipTopics: string;
  tipEmpty: string;
  tipMore: string;
  /** W-25 三态文案（搜索中 / 失败 / 重试钮） */
  tipSearching: string;
  tipError: string;
  retryLabel: string;
  /** 弹窗化新增：按钮的可达名（放大镜） */
  searchLabel: string;
  /** 0503 空态双出口：求种/全站精搜 */
  goRequest?: string;
  goFullSearch: string;
  quickNavLabel: string;
  forumsEnabled: boolean;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hits>(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0); // 失败后「重试」重发当前词
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useFocusTrap(open, rootRef);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape" ||
          ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        setOpen(false);
        if (e.key === "Escape") btnRef.current?.focus();
        else openQuickNav(btnRef.current);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const query = q.trim();
    if (query.length < 2) {
      setHits(EMPTY);
      setBusy(false);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setFailed(false);
    const timer = setTimeout(async () => {
      try {
        const enc = encodeURIComponent(query);
        // 双路各自降级：单路失败不拖垮另一路（null = 该路无结果）
        const load = (url: string) => fetch(url, { signal })
          .then(r => r.ok ? r.json() : null)
          .then(body => body?.data ?? null).catch(() => null);
        const [suggestions, rawTopics] = await Promise.all([
          load(`/api/v1/torrents/suggest?q=${enc}`),
          forumsEnabled ? load(`/api/v1/forums/search?q=${enc}&limit=3`) : null,
        ]);
        if (signal.aborted) return;
        if (!suggestions && !rawTopics) {
          setFailed(true);
          setHits(EMPTY);
          return;
        }
        const torrents: TorrentHit[] = suggestions?.items?.slice(0, 5) ?? [];
        const topics: TopicHit[] = (Array.isArray(rawTopics)
          ? rawTopics
          : rawTopics?.items ?? []
        ).slice(0, 3);
        setHits({ torrents, topics });
      } catch {
        if (!signal.aborted) {
          setFailed(true);
          setHits(EMPTY);
        }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }, 350);
    return () => {
      controller.abort();
      clearTimeout(timer);
      setBusy(false);
    };
  }, [open, q, nonce, forumsEnabled]);

  const typed = q.trim().length >= 2;
  const hasHits = hits.torrents.length + hits.topics.length > 0;
  const allHref = `/torrents?search=${encodeURIComponent(q.trim())}`;
  const fullHref = `/torrents?search=${encodeURIComponent(q)}&search_area=0`;
  return (
    <div className="gsearch">
      <button
        ref={btnRef}
        type="button"
        className="gsearch__btn"
        aria-label={searchLabel}
        title={placeholder}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
             aria-hidden="true">
          <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
          <path d="m20 20-3.8-3.8" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" />
        </svg>
      </button>
      {open && createPortal(
        <div className="gsearch__modal" ref={rootRef} role="dialog"
             aria-modal="true" aria-label={searchLabel} tabIndex={-1}>
          <div className="gsearch__modal-mask" onClick={() => setOpen(false)} />
          <div className="gsearch__pop">
            <form
              action="/torrents"
              method="get"
              className="gsearch__form"
              onSubmit={() => setOpen(false)}
            >
              <input
                type="search"
                name="search"
                className="gsearch__input"
                placeholder={placeholder}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                autoComplete="off"
                aria-label={placeholder}
              />
            </form>
            <button type="button" className="gsearch__item gsearch__item--more"
              onClick={() => {
                setOpen(false);
                openQuickNav(btnRef.current);
              }}>
              <CommandGlyph size={16} />
              {quickNavLabel}
            </button>
            {typed && (
              <div className="gsearch__drop" aria-live="polite">
                {busy ? (
                  <div className="gsearch__state">
                    <BusyLabel label={tipSearching} />
                  </div>
                ) : failed ? (
                  <div className="gsearch__state">
                    <EmptyState compact icon="warning" tone="warn"
                                title={tipError} />
                    <button
                      type="button"
                      className="gsearch__retry"
                      onClick={() => setNonce((n) => n + 1)}
                    >
                      {retryLabel}
                    </button>
                  </div>
                ) : (
                  <>
                    {!hasHits && (
                      <EmptyState
                        compact
                        icon="search"
                        title={tipEmpty}
                        action={
                          <div className="flex flex-col gap-1 text-xs">
                            {goRequest && <a
                              className="text-link"
                              href={`/requests?search=${encodeURIComponent(q)}`}
                            >
                              {goRequest} →
                            </a>}
                            <a
                              className="text-link"
                              href={fullHref}
                            >
                              {goFullSearch} →
                            </a>
                          </div>
                        }
                      />
                    )}
                    {hits.torrents.length > 0 && (
                      <>
                        <div className="gsearch__cap">{tipTorrents}</div>
                        {hits.torrents.map((t) => (
                          <a
                            key={t.id}
                            href={`/torrent/${t.id}`}
                            className="gsearch__item"
                          >
                            <span className="gsearch__name">{t.name}</span>
                            {t.seeders > 0 && (
                              <span className="gsearch__meta">
                                {t.seeders} ↑
                              </span>
                            )}
                          </a>
                        ))}
                        <a
                          href={allHref}
                          className="gsearch__item gsearch__item--more"
                        >
                          {tipMore}
                        </a>
                      </>
                    )}
                    {hits.topics.length > 0 && (
                      <>
                        <div className="gsearch__cap">{tipTopics}</div>
                        {hits.topics.map((t) => (
                          <a
                            key={t.topic_id}
                            href={`/forums/topic/${t.topic_id}`}
                            className="gsearch__item"
                          >
                            <span className="gsearch__name">{t.title}</span>
                          </a>
                        ))}
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
