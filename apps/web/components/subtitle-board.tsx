"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { useSearchParams } from "next/navigation";
import {
  subtitleFilters,
  subtitleQuery,
  SUBTITLE_PAGE_SIZES,
  type SubtitleFilters,
} from "@/lib/subtitle-filters";
import { SubtitleSearch } from "./subtitle-search";
import { api } from "@/lib/api-client";
import { useI18n } from "@/i18n/client";
import { useDebounced } from "@/lib/hooks/use-debounced";
import type {
  SubtitleListResp,
  SubtitleRow,
} from "@/components/subtitle-board-shared";
import {
  boldRule,
  loadLangDict,
  SubtitleListTable,
} from "@/components/subtitle-board-table";
import { SubtitleAwardsBoard } from "@/components/subtitle-awards-board";
import { SubtitleRequestPanel } from "@/components/subtitle-request-panel";
import { SubtitleUploadForm } from "@/components/subtitle-upload-form";
import { SubtitlePager } from "@/components/subtitle-pager";

// 字幕区（参考站 subtitles.php 复刻 + 0146 治理）：
// 标题条 → 规则卡（按 kind 切影视/歌词两套）→ 上传表单（元数据 + kind 显隐）
// → 筛选条 → 分页列表（评分/真实大小/坏字幕标记）→ 求字幕悬赏（pots）。

export function SubtitleBoard({
  fixedTorrentId,
}: {
  fixedTorrentId?: number;
}) {
  const { dict } = useI18n();
  const t = dict.subtitles;
  const [kind, setKind] = useState<"subtitle" | "lyric">("subtitle");
  const [langs, setLangs] = useState<
    { code: string; name: string; flag: string }[]
  >([]);
  const [rows, setRows] = useState<SubtitleRow[]>([]);
  const [total, setTotal] = useState(0);
  const params = useSearchParams();
  const [filters, setFilters] = useState(() => subtitleFilters(params));
  const update = (patch: Partial<SubtitleFilters>) =>
    setFilters((prev) => ({ ...prev, page: 1, ...patch }));
  const {
    search: draft,
    lang: langCode,
    ai: aiFilter,
    letter,
    page,
    per: perPage,
  } = filters;
  const search = useDebounced(draft, 400);
  const [loading, setLoading] = useState(true);
  const listQuery = subtitleQuery({ ...filters, search });
  useEffect(() => {
    if (fixedTorrentId || draft !== search || location.search === listQuery)
      return;
    window.history.replaceState(null, "", location.pathname + listQuery);
  }, [fixedTorrentId, listQuery, draft, search]);
  // 上传表单
  const [msg, setMsg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    loadLangDict().then(setLangs);
    fetch("/api/v1/site-profile")
      .then((r) => r.json())
      .then((b: { data?: { subtitle_kind?: string } }) => {
        if (b.data?.subtitle_kind === "lyric") setKind("lyric");
      })
      .catch(() => {});
  }, []);

  const query = useRef(0);
  const load = useCallback(async () => {
    const current = ++query.current;
    setFailed(false);
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (langCode) params.set("lang_id", langCode);
      if (letter) params.set("letter", letter);
      if (aiFilter) params.set("ai", aiFilter);
      if (fixedTorrentId) {
        params.set("torrent_id", String(fixedTorrentId));
      }
      params.set("page", String(page));
      params.set("per_page", String(perPage));
      const resp = await api.get<SubtitleListResp | SubtitleRow[]>(
        `/api/v1/subtitles?${params.toString()}`,
      );
      if (current !== query.current) return;
      if (Array.isArray(resp)) {
        setRows(resp);
        setTotal(resp.length);
      } else {
        setRows(resp.items);
        setTotal(resp.total);
      }
    } catch {
      if (current !== query.current) return;
      setRows([]);
      setTotal(0);
      // P-314：读列表失败不能再演成「暂无字幕 / 共 0 条」。本文件的 msg state
      // 从来没被渲染（只有声明与写入），故用真的会渲染到屏幕的 failed 状态。
      setFailed(true);
    } finally {
      if (current === query.current) setLoading(false);
    }
  }, [search, langCode, letter, aiFilter, page, perPage, fixedTorrentId]);

  useEffect(() => {
    if (search === draft) void load();
    else query.current++;
  }, [load, draft, search]);
  const pending = loading || search !== draft;
  const filtered = !!(search || langCode || letter || aiFilter);

  const rules = kind === "lyric" ? (t.lyricRules ?? t.rules) : t.rules;

  const pages = Math.max(1, Math.ceil(total / perPage));

  return (
    <div className="subtitles-wrap">
      <header className="subtitles-head">
        <span className="subtitles-head__mark" aria-hidden="true">
          <Icon name="subtitle" />
        </span>
        <strong>{t.title}</strong>
        <span className="subtitle-actions">
          {!fixedTorrentId && (
            <a className="text-link" href="#subtitle-requests">
              {t.reqTitle}
            </a>
          )}
          <SubtitleUploadForm
            kind={kind}
            langs={langs}
            fixedTorrentId={fixedTorrentId}
            onMsg={setMsg}
            onUploaded={() => {
              load();
              setReloadKey((k) => k + 1);
            }}
          />
        </span>
      </header>

      {msg && (
        <p
          role="status"
          className="mx-4 mt-2 rounded-[var(--r-sm)] px-3 py-2
            text-sm text-[var(--text-strong)]"
        >
          {msg}
        </p>
      )}
      {/* 规则卡（kind 两套）：收进 details 折叠（2026-11-15——六条规则
          整块平铺把搜索条和列表往下挤一屏，规则是发上传前才需要读的辅线；
          与保种区工具抽屉同款交互） */}
      <details className="subtitles-rules">
        <summary
          className={
            "cursor-pointer select-none text-[0.90625rem] font-bold " +
            "text-[var(--text-brand)]"
          }
        >
          {t.rulesTitle}
        </summary>
        <ul className="!mt-2">
          {rules.map((r) => (
            <li key={r} dangerouslySetInnerHTML={{ __html: boldRule(r) }} />
          ))}
        </ul>
        <p className="subtitles-required-note">
          {t.requiredNote.replace("*", "*")}
        </p>
      </details>

      <SubtitleSearch filters={filters} update={update} langs={langs} />
      <div className="subtitle-results">
        <span role="status">
          {pending
            ? dict.common.loading
            : !failed &&
              dict.common.totalItems.replace("{n}", String(total))}
        </span>
        <label>
          {t.perPageLabel}
          <select
            value={perPage}
            onChange={(e) => update({ per: Number(e.target.value) })}
          >
            {SUBTITLE_PAGE_SIZES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {!pending &&
        (failed ? (
          <div className="subtitle-state" role="alert">
            {dict.common.loadFailed}
            <button type="button" className="btn2" onClick={load}>
              {dict.common.retry}
            </button>
          </div>
        ) : rows.length === 0 ? (
          <p role="status" className="subtitle-state">
            {filtered ? t.noMatches : t.empty}
          </p>
        ) : (
          <SubtitleListTable
            rows={rows}
            query={listQuery}
            onMsg={setMsg}
            onReload={load}
            langs={langs}
          />
        ))}
      {!pending && !failed && (pages > 1 || page > 1) && (
        <SubtitlePager
          page={page}
          pages={pages}
          total={total}
          onPage={(n) => {
            update({ page: Math.min(n, pages) });
            document
              .querySelector(".subtitles-search-form")
              ?.scrollIntoView();
          }}
        />
      )}

      {/* 求字幕悬赏（pots）+ 评选榜（0148） */}
      {!fixedTorrentId && (
        <>
          <SubtitleRequestPanel
            langs={langs}
            onMsg={setMsg}
            reloadKey={reloadKey}
          />
          <section className="mt-6">
            <h2 className="mb-2 text-base font-bold">
              {t.awardTitle ?? "Golden"}
            </h2>
            {/* 评选榜开关（subtitle_award，0148 C5）：关闭时不再渲染空榜 */}
            <SubtitleAwardsBoard />
          </section>
        </>
      )}
    </div>
  );
}
