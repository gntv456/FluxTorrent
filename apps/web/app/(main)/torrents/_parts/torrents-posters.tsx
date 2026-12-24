/**
 * 海报墙（不聚合，view=poster）：种子粒度 2/3 网格。
 *
 * 2026-12-04 降噪两轮定稿（用户逐图拍板）：卡面只留三签——
 * 左上分类（wk-eyebrow 轻纱）、右上促销（有促销才出现）、
 * 左下官方（是官种才出现）；片名走 title + 详情页，底部信息条退役。
 * 从 torrents-cards.tsx 拆出（行数门禁），WALL 常量与 Cover 随迁。
 */

import Link from "next/link";
import type { TorrentListItem } from "@fluxtorrent/domain-types";
import {
  promotionBadge,
  promoLeftCompact,
} from "@/lib/format";
import {
  promoSemanticClassStandalone as promoSemanticClass,
} from "@/components/torrent-table-badges";
import { catColor } from "@/lib/site-profile";
import { Icon } from "@/components/icons";
import { PosterImage } from "@/components/poster-image";
import { Badge } from "@/components/ui/badge";
import type { Dict } from "@/i18n/zh-CN";

const WALL_CLS =
  "grid list-none gap-3 p-0 " +
  "grid-cols-[repeat(auto-fill,minmax(132px,1fr))]";
const WALL_LI_CLS = "min-w-0";
const WALL_ITEM_CLS =
  "group relative block overflow-hidden rounded-xl border border-line " +
  "bg-[var(--surface-card)]";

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
      aria-hidden
    >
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

/** 右上促销签：仅进行中促销才渲染（免费/折扣 + 剩余天数）。 */
function PromoOnly({ t, dict }: { t: TorrentListItem; dict: Dict }) {
  const promo = promotionBadge(
    (t.promotion as TorrentListItem["promotion"]) ?? null,
  );
  if (!promo) return null;
  const left = promoLeftCompact(t.promotion_ends_at);
  const promoCls =
    promo.key === "free"
      ? "torrents-promo torrents-promo--free"
      : "torrents-promo";
  return (
    <span className={promoCls}>
      {dict.promotion[promo.key]}
      {left && <span className="torrents-promo-left">{left}</span>}
    </span>
  );
}

export function TorrentPosters({
  items,
  dict,
  colors,
  catNames,
  itemActions,
}: {
  items: TorrentListItem[];
  dict: Dict;
  colors: Record<number, string>;
  /** {category_id: 分类名}（page.tsx 从 site-profile 投影） */
  catNames?: Record<number, string>;
  itemActions?: Record<number, React.ReactNode>;
}) {
  return (
    <ul className={WALL_CLS}>
      {items.map((t) => (
        <li
          key={t.id}
          data-torrent-id={t.id}
          className={
            [
              WALL_LI_CLS,
              promoSemanticClass(t.promotion),
              t.seeders === 0 ? "torrent-dead" : undefined,
              t.official ? "torrent-official" : undefined,
            ].filter(Boolean).join(" ") || undefined
          }
        >
          <Link
            href={`/torrent/${t.id}`}
            className={WALL_ITEM_CLS}
            title={t.name}
          >
            <span className="relative block" style={{ aspectRatio: "2 / 3" }}>
              <Cover
                t={t}
                className="absolute inset-0 h-full w-full"
                sizes="(max-width: 639px) 30vw, 180px"
                colors={colors}
              />
            </span>
            {/* 左上：分类 */}
            {catNames?.[t.category_id] && (
              <span className="wk-eyebrow">{catNames[t.category_id]}</span>
            )}
            {/* 右上：仅促销 */}
            {t.promotion && (
              <span className="absolute right-1.5 top-1.5">
                <PromoOnly t={t} dict={dict} />
              </span>
            )}
            {/* 左下：官方（仅官种；Badge 原语叠 torrents-tag 主题皮） */}
            {t.official && (
              <span className="absolute left-1.5 bottom-1.5">
                <Badge
                  tone="brand"
                  variant="solid"
                  size="sm"
                  className="torrents-tag torrents-tag--official"
                >
                  {dict.torrents.officialTag}
                </Badge>
              </span>
            )}
          </Link>
          {itemActions?.[t.id] && (
            <div className="mt-1">{itemActions[t.id]}</div>
          )}
        </li>
      ))}
    </ul>
  );
}
