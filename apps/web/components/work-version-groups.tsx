"use client";

/**
 * 作品页「所有种子版本」面板（2026-12-17 UI 细节批，对标同类站的版本管理）：
 * 按画质档分组（UHD / HD / SD / 其它）→ 每组默认展开 4 条、其余折叠 →
 * 组头五列可排序 → 勾选 2–4 条并排比较。
 *
 * 画质档用 `nameChips` 的 RES 档位判定（与行上显示的 4K/1080P 胶囊同源），
 * 不另问后端要 tier：`torrent_sections` 的 standard 维度只有新种才填，
 * 后端派生的 tier 对老数据一律落 Other；发布名里的 2160p/1080p 反而最全。
 *
 * 排序在客户端做：单作品的版本数通常 ≤ 几十条，不值得一次往返。
 * 比较不调接口——并排展示的就是行上已有的解析结果。
 */

import { useMemo, useState } from "react";
import type { TorrentListItem } from "@fluxtorrent/domain-types";
import { nameChips } from "@/lib/release-name";
import { formatBytes } from "@/lib/format";
import { useI18n } from "@/i18n/client";
import { Badge } from "@/components/ui/badge";
import { WorkSeedRow } from "@/components/work-seed-row";

/** 每组默认露出几条，其余折叠成「显示更多（还有 N 个）」 */
const GROUP_PREVIEW = 4;
/** 比较并排最多几条（再多就挤成一团，失去对照意义） */
const COMPARE_MAX = 4;

type SortKey = "created" | "size" | "seeders" | "leechers" | "completed";

/** 画质档 → 组序（UHD 在前；无画质信息的归「其它」殿后） */
const TIER_ORDER = ["4K", "1080P", "720P", ""] as const;

function tierOf(name: string, subs: string): string {
  return (
    nameChips(name, subs).find((c) => c.cls === "wk-c4k")?.text ?? ""
  );
}

export function WorkVersionGroups({
  items,
  now,
}: {
  items: TorrentListItem[];
  /** 服务端渲染时刻：透传给行，客户端用同一 now 复算倒计时 */
  now: number;
}) {
  const { dict } = useI18n();
  const d = dict.works;
  const [sortKey, setSortKey] = useState<SortKey>("created");
  const [asc, setAsc] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<number[]>([]);

  const groups = useMemo(() => {
    const by = new Map<string, TorrentListItem[]>();
    for (const t of items) {
      const k = tierOf(t.name, d.chipSubs);
      const arr = by.get(k);
      if (arr) arr.push(t);
      else by.set(k, [t]);
    }
    // dir 同时作用于主键与并列时的 id 次序——此前只乘在 id 上，
    // 「↑」只是箭头变了、行序不反转（2026-12-18 审查 #5）
    const dir = asc ? 1 : -1;
    const val = (t: TorrentListItem, k: SortKey): number =>
      k === "created" ? new Date(t.created_at).getTime()
      : k === "size" ? t.size
      : k === "seeders" ? t.seeders
      : k === "leechers" ? t.leechers
      : t.times_completed;
    return [...by.entries()]
      .sort(
        ([a], [b]) =>
          TIER_ORDER.indexOf(a as (typeof TIER_ORDER)[number]) -
          TIER_ORDER.indexOf(b as (typeof TIER_ORDER)[number]),
      )
      .map(([tier, rows]) => [
        tier,
        [...rows].sort(
          (a, b) =>
            dir * (val(a, sortKey) - val(b, sortKey)) ||
            dir * (a.id - b.id),
        ),
      ] as const);
  }, [items, sortKey, asc, d.chipSubs]);

  function toggleSort(k: SortKey) {
    if (k === sortKey) setAsc((v) => !v);
    else {
      setSortKey(k);
      setAsc(false);
    }
  }
  function togglePick(id: number) {
    setPicked((p) =>
      p.includes(id)
        ? p.filter((x) => x !== id)
        : p.length >= COMPARE_MAX
          ? p
          : [...p, id],
    );
  }
  const pickedRows = items.filter((t) => picked.includes(t.id));

  const arrow = (k: SortKey) =>
    k === sortKey ? (asc ? "↑" : "↓") : "↕";
  /** 列头单元：列名 + 排序钮。列宽由外层 .wk-shead 的格子决定，
   *  钮不撑宽（数字列最窄 56px，「完成 ↓」要放得下）。 */
  const th = (k: SortKey, label: string, cls: string) => (
    <span className={cls}>
      <button
        type="button"
        className={`wk-vsort${k === sortKey ? " is-on" : ""}`}
        aria-pressed={k === sortKey}
        aria-label={`${label}${k === sortKey ? (asc ? " ↑" : " ↓") : ""}`}
        title={d.sortBy}
        onClick={() => toggleSort(k)}
      >
        <span className="wk-vsort-label">{label}</span>
        <span className="wk-vsort-arrow" aria-hidden>
          {arrow(k)}
        </span>
      </button>
    </span>
  );

  return (
    <div className="wk-vgroups">
      {/* 列头 = 排序条：复用 .wk-shead 的 8 列模板（桌面全列、手机断点隐藏
          时间/下载/完成三列的既有规则一并生效），前面只多一格复选框位。
          ⚠ 此前面板把这张列头丢了——七个数字列没有标签（2026-12-18 审查 #4）。
          sorts 依次对应 时间/大小/做种/下载/完成 五列。 */}
      <div className="wk-vbar">
        <span className="wk-vbar-pick" aria-hidden />
        <div className="wk-shead wk-shead--sort">
          <span aria-hidden />
          <span className="wk-name">{dict.torrents.colTitle}</span>
          {th("created", dict.torrents2.dateLegend, "wk-time")}
          {th("size", dict.torrents.colSize, "wk-size")}
          {th("seeders", dict.torrents.colSeeders, "wk-seed")}
          {th("leechers", dict.torrents.colLeechers, "wk-leech")}
          {th("completed", dict.torrents.colCompleted, "wk-done")}
          <span className="wk-act">{dict.torrents.colActions}</span>
        </div>
      </div>
      {groups.map(([tier, rows]) => {
        const open = expanded.has(tier);
        const shown = open ? rows : rows.slice(0, GROUP_PREVIEW);
        const rest = rows.length - shown.length;
        return (
          <section key={tier || "other"} className="wk-vgroup">
            <header className="wk-vgroup-h">
              {tier ? (
                <Badge variant="solid" className="wk-vgroup-tier">
                  {tier}
                </Badge>
              ) : null}
              <span className="wk-vgroup-n">
                {d.versionsCount
                  .replace("{n}", String(rows.length))
                  .replace("{t}", tier || d.tierOther)}
              </span>
            </header>
            {shown.map((t) => (
              <div key={t.id} className="wk-vrow">
                <input
                  type="checkbox"
                  className="wk-vpick"
                  checked={picked.includes(t.id)}
                  aria-label={d.comparePick}
                  disabled={
                    !picked.includes(t.id) && picked.length >= COMPARE_MAX
                  }
                  onChange={() => togglePick(t.id)}
                />
                <WorkSeedRow t={t} now={now} />
              </div>
            ))}
            {rest > 0 && (
              <button
                type="button"
                className="wk-vmore"
                onClick={() =>
                  setExpanded((s) => new Set(s).add(tier))
                }
              >
                {d.showMore.replace("{n}", String(rest))}
              </button>
            )}
          </section>
        );
      })}
      {pickedRows.length === 1 && (
        /* 勾了 1 条：比较面板要 2 条才出，先给条提示 + 撤销口
           （不放列头——操作列只有 76px，英文「Clear comparison」放不下） */
        <div className="wk-vcompare wk-vcompare--hint" role="status">
          <div className="wk-vcompare-h">
            <span>{d.compareNeedMore}</span>
            <button
              type="button"
              className="wk-vbar-clear"
              onClick={() => setPicked([])}
            >
              {d.compareClear}
            </button>
          </div>
        </div>
      )}
      {pickedRows.length >= 2 && (
        <div className="wk-vcompare" role="region" aria-label={d.compareTitle}>
          <div className="wk-vcompare-h">
            <span>{d.compareTitle}</span>
            <button
              type="button"
              className="wk-vbar-clear"
              onClick={() => setPicked([])}
            >
              ✕
            </button>
          </div>
          <table className="wk-vcompare-t">
            <thead>
              <tr>
                <th />
                {pickedRows.map((t) => (
                  <th key={t.id} title={t.name}>
                    {t.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <CompareRow
                label={d.cmpSpecs}
                cells={pickedRows.map((t) =>
                  nameChips(t.name, d.chipSubs).map((c) => (
                    <Badge
                      key={c.cls + c.text}
                      size="sm"
                      className={`wk-vcmp-chip ${c.cls}`}
                    >
                      {c.text}
                    </Badge>
                  )),
                )}
              />
              <CompareRow
                label={dict.torrents.colSize}
                cells={pickedRows.map((t) => formatBytes(t.size))}
              />
              <CompareRow
                label={dict.torrents.colSeeders}
                cells={pickedRows.map((t) => String(t.seeders))}
              />
              <CompareRow
                label={dict.torrents.colCompleted}
                cells={pickedRows.map((t) => String(t.times_completed))}
              />
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CompareRow({
  label,
  cells,
}: {
  label: string;
  cells: React.ReactNode[];
}) {
  return (
    <tr>
      <th>{label}</th>
      {cells.map((c, i) => (
        <td key={i}>
          {Array.isArray(c) && c.length === 0 ? "—" : c}
        </td>
      ))}
    </tr>
  );
}
