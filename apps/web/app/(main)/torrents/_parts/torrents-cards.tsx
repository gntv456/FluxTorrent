/**
 * 种子列表的卡片视图与海报墙（方案阶段二：三视图）。
 *
 * 与表格视图共享同一份数据（列表接口已返回 poster/rating/promotion 两列），
 * 纯呈现差异：卡片=左封面右信息（信息密度接近表格，适合浏览）；
 * 海报墙=网格海报（视觉优先，适合找片）。
 * 无 hooks，保持 server component；封面图一律 loading="lazy"。
 */

import Link from "next/link";
import type { TorrentListItem } from "@fluxtorrent/domain-types";
import { formatBytes, promoLeftCompact, promotionBadge } from "@/lib/format";
import {
  promoSemanticClassStandalone as promoSemanticClass,
} from "@/components/torrent-table-badges";
import { shjCatHue } from "@/components/torrent-table-badges";
import { catColor } from "@/lib/site-profile";
import { Icon } from "@/components/icons";
import { PosterImage } from "@/components/poster-image";
import type { Dict } from "@/i18n/zh-CN";

const clamp2: React.CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};
// —— 样式常量（行宽门禁 ≤80：长 className 一律提到这里，别写在 JSX 里） ——
const CARD_CLS =
  "flex h-full gap-3 rounded-xl border border-line " +
  "bg-[var(--surface-card)] p-3 transition-colors hover:border-sky";
const CARD_TITLE_CLS =
  "text-[0.84375rem] font-semibold leading-snug text-ink hover:text-sky-deep";
const STATS_CLS =
  "num flex flex-wrap items-center gap-x-3 gap-y-0.5 " +
  "text-[0.71875rem] text-sub";
// 海报墙（0427 流式列 → 2026-11-11 改自适应网格）：旧版硬编码 1/6 宽
// （宽屏每格 220px+，显著大于聚合瀑布墙的 auto-fill 132px——「不聚合时
// 卡片太大」）。110px 首版被反馈「太密」——对齐聚合瀑布墙 .wk-wall 的
// 同款密度：minmax(132px) + gap 12px，两视图视觉一致。
/* WALL 常量随海报墙拆迁 torrents-posters.tsx（2026-12-04） */
/* 2026-12-04 降噪改版：WALL_BAR/TITLE/STATS 底部信息条三常量随文字条一起退役 */

/** 封面（外链 poster；无图/挂图回退分类色块 + 唱片图标） */
function Cover({
  t,
  className,
  sizes,
  colors,
}: {
  t: TorrentListItem;
  className: string;
  sizes?: string;
  colors: Record<number, string>;
}) {
  const fallbackBg = catColor(colors, t.category_id);
  const fallback = (
    <span
      className={`${className} flex items-center justify-center text-white/85`}
      style={{ background: fallbackBg }}
      data-shj-hue={shjCatHue(fallbackBg)}
      aria-hidden
    >
      {/* 与表格视图同款 fallback：分类色块 + 唱片图标
          （此前用种子名首字符，遇到「【官种】…」这类命名会只显示一个「【」） */}
      <Icon name="disc" size={22} />
    </span>
  );
  return (
    <PosterImage
      src={t.poster}
      alt=""
      size="lg"
      className={`${className} object-cover`}
      sizes={sizes}
      fallback={fallback}
    />
  );
}

function PromoBadges({ t, dict }: { t: TorrentListItem; dict: Dict }) {
  const promo = promotionBadge(
    (t.promotion as TorrentListItem["promotion"]) ?? null,
  );
  const isNew = Date.now() - new Date(t.created_at).getTime() < 3 * 86400000;
  const userTags = t.tags ?? [];
  // 0170 审核状态徽标：待审(0)/通过(1)/被拒(2)/暂缓(4) 全态显示（每颗种都带图标）
  const approval =
    t.approval_status === 0 ||
    t.approval_status === 1 ||
    t.approval_status === 2 ||
    t.approval_status === 4
      ? t.approval_status
      : null;
  if (
    !promo &&
    !isNew &&
    !t.official &&
    approval === null &&
    userTags.length === 0
  )
    return null;
  const promoCls =
    promo && promo.key === "free"
      ? "torrents-promo torrents-promo--free"
      : "torrents-promo";
  const left = promoLeftCompact(t.promotion_ends_at);
  return (
    <span className="flex flex-wrap items-center gap-1">
      {promo && (
        <span className={promoCls}>
          {dict.promotion[promo.key]}
          {left && <span className="torrents-promo-left">{left}</span>}
        </span>
      )}
      {t.official && (
        <span className="torrents-tag torrents-tag--official">
          {dict.torrents.officialTag}
        </span>
      )}
      {isNew && (
        <span className="torrents-new">{dict.torrents.newTag}</span>
      )}
      {/* 0170 审核状态徽标：与表格行同款（待审琥珀 / 被拒红 / 暂缓灰） */}
      {approval !== null && (
        <span
          className={
            approval === 0
              ? "torrents-approval"
              : approval === 1
                ? "torrents-approval torrents-approval--approved"
                : approval === 2
                  ? "torrents-approval torrents-approval--rejected"
                  : "torrents-approval torrents-approval--held"
          }
        >
          {approval === 0
            ? dict.torrents.statusPending
            : approval === 1
              ? dict.torrents.statusApproved
              : approval === 2
                ? dict.torrents.statusRejected
                : dict.torrents.statusHeld}
        </span>
      )}
      {/* 用户标签徽标（0159 P1）：与表格行同口径，消费字典样式列 */}
      {userTags.slice(0, 3).map((b) => (
        <span
          key={b.id}
          className="torrents-tag torrents-tag--user"
          style={
            b.bg_color
              ? { background: b.bg_color, color: b.color || undefined }
              : undefined
          }
        >
          {b.name}
        </span>
      ))}
      {userTags.length > 3 && (
        <span
          className="torrents-tag torrents-tag--user torrents-tag--more"
          title={userTags.slice(3).map((b) => b.name).join(" / ")}
        >
          +{userTags.length - 3}
        </span>
      )}
    </span>
  );
}

function Stats({ t, dict }: { t: TorrentListItem; dict: Dict }) {
  const t2 = dict.torrents;
  return (
    <span className={STATS_CLS}>
      <span title={t2.colSeeders}>🌱 {t.seeders}</span>
      <span title={t2.colLeechers}>⬇️ {t.leechers}</span>
      <span title={t2.colCompleted}>✅ {t.times_completed}</span>
      <span title={t2.colSize}>{formatBytes(t.size)}</span>
      <span title={t2.colComments}>💬 {t.comments}</span>
    </span>
  );
}

/** 卡片视图：左封面（2:3，79×104）+ 右信息，一屏 3 列（xl） */
export function TorrentCards({
  items,
  dict,
  colors,
  itemActions,
}: {
  items: TorrentListItem[];
  dict: Dict;
  colors: Record<number, string>;
  itemActions?: Record<number, React.ReactNode>;
}) {
  return (
    <ul className="grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((t) => (
        // DOM 契约与表格行同口径（NP pro_* + 断种/官种），脚本三视图通用
        <li
          key={t.id}
          data-torrent-id={t.id}
          className={
            [
              promoSemanticClass(t.promotion),
              t.seeders === 0 ? "torrent-dead" : undefined,
              t.official ? "torrent-official" : undefined,
            ].filter(Boolean).join(" ") || undefined
          }
        >
          <article className={CARD_CLS}>
            <Link href={`/torrent/${t.id}`} className="shrink-0">
              <Cover
                t={t}
                className="h-[104px] w-[79px] rounded-lg object-cover"
                sizes="79px"
                colors={colors}
              />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <PromoBadges t={t} dict={dict} />
              <Link
                href={`/torrent/${t.id}`}
                className={CARD_TITLE_CLS}
                style={clamp2}
                title={t.name}
              >
                {t.name}
              </Link>
              {t.small_descr && (
                <span className="truncate text-[0.71875rem] text-sub">
                  {t.small_descr}
                </span>
              )}
              <span className="mt-auto">
                <Stats t={t} dict={dict} />
              </span>
              {itemActions?.[t.id]}
            </div>
          </article>
        </li>
      ))}
    </ul>
  );
}
/* 海报墙（TorrentPosters）2026-12-04 拆出 → torrents-posters.tsx
   （行数门禁 + 卡面三签口径独立演进：左上分类/右上促销/左下官方）。 */
