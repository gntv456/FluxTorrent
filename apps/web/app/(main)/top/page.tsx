/* 排行榜窄屏样式（路由级加载，不回灌 pages.css） */
import "@/app/styles/top-mobile.css";
import { getTopBoards, TopRow } from "@/lib/data";
import { formatBytes, avatarFrameStyle, FrameImageOverlay } from "@/lib/format";
import { getDict } from "@/i18n/server";
import { dateLocale, fmt } from "@/i18n/config";
import type { Dict } from "@/i18n/zh-CN";
import { ErrorPanel } from "@/components/ui/error-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { TopTorrentBoards } from "@/components/top-torrents";

export const dynamic = "force-dynamic";

/** 排行榜（同类站 top.php 口径）：六榜卡片两行 —— 最多魔力/上传量/下载量/最长做种时间/后宫时魔/发种量
 *  四态（W-27）：失败 ErrorPanel（/top/boards 挂）/ 全空 EmptyState
 *  （新站六榜全空是真实状态，不再是六张「暂无」卡片堆叠）。 */

function medal(rank: number): string {
  if (rank === 1) return "🏆";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `${rank}`;
}

function fmtDuration(hours: number, t: Dict["top"]): string {
  const h = Math.max(0, Math.floor(hours));
  const months = Math.floor(h / 720);
  const days = Math.floor((h % 720) / 24);
  if (months > 0) return fmt(t.durMonthsDays, { m: months, d: days });
  if (days > 0) return fmt(t.durDaysHours, { d: days, h: h % 24 });
  return fmt(t.durHours, { h });
}

function Avatar({ u }: { u: TopRow }) {
  // 框图优先，否则 CSS 描边；容器 relative 供叠层定位。
  // E 批口径：头像（含框叠层）不走 PosterImage——那是海报专用件。
  const style = u.avatar_frame_image
    ? undefined
    : avatarFrameStyle(u.avatar_frame_css);
  if (u.avatar_url) {
    return (
      <span className="relative inline-flex h-8 w-8 shrink-0" style={style}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={u.avatar_url}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-8 w-8 rounded-full border border-[var(--compat-line)] object-cover"
        />
        <FrameImageOverlay url={u.avatar_frame_image} />
      </span>
    );
  }
  return (
    <span
      /* 头像占位的字色取 --text-strong（随主题翻转）：原取 --compat-orange-dark，
         夜档下是品牌亮色字，压 15% 品牌染色的行底只有 4.1–4.2（2026-12-20 全路由实测） */
      className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full
        bg-[var(--compat-orange)]/15 text-sm font-black text-[var(--text-strong)]"
      style={style}
    >
      {u.username.slice(0, 1).toUpperCase()}
      <FrameImageOverlay url={u.avatar_frame_image} />
    </span>
  );
}

/** 榜单数值列的表头单位。
 *  ZT2（2026-10-03）：原实现按**本地化标题**猜单位（`title.includes("做种"/"后宫"/
 *  "魔力")`）——标题一翻译（en/zh-TW/ja）所有分支即失效，列头永远退化成「数量」。
 *  改为由调用方按后端的**稳定 board key**显式传入，与语言无关。 */
type BoardUnit = "size" | "hours" | "perHour" | "magic" | "count";

function valueHeader(unit: BoardUnit, currency: string, t: Dict["top"]): string {
  if (unit === "size") return t.unitSize;
  if (unit === "hours") return t.unitHours;
  if (unit === "perHour") return t.unitPerHour;
  if (unit === "magic") return currency;
  return t.unitCount;
}

function Board({
  icon,
  title,
  rows,
  empty,
  fmt,
  unit,
  currency,
  t,
}: {
  icon: string;
  title: string;
  rows: TopRow[];
  empty: string;
  fmt: (v: number) => string;
  unit: BoardUnit;
  currency: string;
  t: Dict["top"];
}) {
  return (
    <section className="brand-panel overflow-hidden">
      <header className="brand-panel__head justify-center">
        <h2>
          <span aria-hidden="true">{icon}</span> {title}
        </h2>
      </header>
      {rows.length === 0 ? (
        <p className="funbox__empty">{empty}</p>
      ) : (
        <table className="top-board w-full border-collapse">
          <thead>
          <tr
            className="border-b border-[var(--border-soft)]
              text-[0.75rem] text-[var(--text-faint)]"
          >
              <th className="w-12 py-2 pl-3 text-left font-bold">
                {t.colRank}
              </th>
              <th className="py-2 text-left font-bold">{t.colUser}</th>
              <th className="py-2 pr-3 text-right font-bold">
                {valueHeader(unit, currency, t)}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr
                key={`${u.rank}-${u.username}`}
                className={`border-b border-dashed border-[var(--border-soft)] last:border-0 ${
                  u.rank === 1
                    ? "bg-[var(--promo-free-bg)]/60"
                    : u.rank === 2
                      ? "bg-[var(--compat-cream)]"
                      : u.rank === 3
                        ? "bg-[var(--promo-x2-bg)]/40"
                        : ""
                }`}
              >
                <td className="py-2 pl-3 text-sm font-bold text-[var(--text-faint)]">
                  {medal(u.rank)}
                </td>
                <td className="min-w-0 py-2">
                  <div className="flex items-center gap-2">
                    <Avatar u={u} />
                    <div className="min-w-0">
                      <a
                        href={`/users/${u.id}`}
                        className="tapx--x block max-w-[160px] truncate
                          text-sm font-bold text-ink hover:text-[var(--sky-text)]"
                      >
                        {u.username}
                      </a>
                      <span
                        className="block max-w-[160px] truncate
                          text-[0.75rem] text-[var(--text-faint)]"
                      >
                        {u.title || u.class_name}
                      </span>
                    </div>
                  </div>
                </td>
                <td className="py-2 pr-3 text-right text-sm font-bold text-ink">
                  {fmt(u.val)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default async function TopPage() {
  const { dict, locale, currency } = await getDict();
  const t = dict.top;
  // 四态（W-27）：区分「接口挂」与「全空」——原实现 catch 后吞成空数组，
  // 后端故障会被误报成六榜「暂无数据」。
  let b: Awaited<ReturnType<typeof getTopBoards>> | null = null;
  let err: unknown = null;
  try {
    b = await getTopBoards();
  } catch (e) {
    err = e;
  }
  const allEmpty =
    b !== null &&
    [b.bonus, b.uploaded, b.downloaded, b.seedtime, b.hourly, b.torrents].every(
      (r) => r.length === 0,
    );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={`${dict.my.homeCrumb} / ${t.title}`}
        title={t.title}
        sub={t.sub}
        aside={
          b ? <span className="sticker">{t.badgeSix}</span> : undefined
        }
      />
      {/* 0424 P1-1：内容热榜三件套（今日/本周/免费），取数失败静默省略
          （用户六榜的 ErrorPanel 口径不变，内容榜是增量不是承重面） */}
      <TopTorrentBoards />
      {err !== null ? (
        <ErrorPanel
          error={err}
          retryHref="/top"
          desc={t.errorDesc}
        />
      ) : allEmpty ? (
        <EmptyState
          icon="trophy"
          title={t.emptyAll}
          desc={t.emptyAllDesc}
        />
      ) : (
        b && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Board
              currency={currency}
              icon="💰"
              title={t.boardBonus.replace("{magic}", currency)}
              rows={b.bonus}
              empty={t.empty}
              unit="magic"
              t={t}
              fmt={(v) => Math.round(v).toLocaleString(dateLocale(locale))}
            />
            <Board
              currency={currency}
              icon="⬆️"
              title={t.boardUploaded}
              rows={b.uploaded}
              empty={t.empty}
              unit="size"
              t={t}
              fmt={formatBytes}
            />
            <Board
              currency={currency}
              icon="⬇️"
              title={t.boardDownloaded}
              rows={b.downloaded}
              empty={t.empty}
              unit="size"
              t={t}
              fmt={formatBytes}
            />
            <Board
              currency={currency}
              icon="⏳"
              title={t.boardSeedtime}
              rows={b.seedtime}
              empty={t.empty}
              unit="hours"
              fmt={(v) => fmtDuration(v, t)}
              t={t}
            />
            <Board
              currency={currency}
              icon="💒"
              title={t.boardHourly}
              rows={b.hourly}
              empty={t.empty}
              unit="perHour"
              t={t}
              fmt={(v) => v.toFixed(2)}
            />
            <Board
              currency={currency}
              icon="🌱"
              title={t.boardTorrents}
              rows={b.torrents}
              empty={t.empty}
              unit="count"
              t={t}
              fmt={(v) => Math.round(v).toLocaleString(dateLocale(locale))}
            />
          </div>
        )
      )}
    </div>
  );
}
