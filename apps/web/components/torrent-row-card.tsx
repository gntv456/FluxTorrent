"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { api, ApiError } from "@/lib/api-client";
import { toast } from "@/components/ui/toast";
import { useIsCompact } from "@/lib/hooks/use-media";
import { useSwipe } from "@/lib/hooks/use-swipe";
import { promotionBadge } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/icons";
import { catColor } from "@/lib/site-profile";
import { shjCatHue } from "@/components/torrent-table-badges";
import { formatBytes } from "@/lib/format";
import { PosterImage } from "@/components/poster-image";
import { TorrentSpecs } from "@/components/torrent-specs";
import { useTorrentDownload } from "@/components/use-torrent-download";

/** 行卡片最小数据形状（M5.2 下沉共享）：torrents 列表的 TorrentListItem
 *  是超集；my/torrentlist 的 SnatchRow 子集也能喂（poster/promotion 等
 *  可选字段缺省时自动退化为纯色封面 + 无徽标）。 */
export type RowCardItem = {
  id: number;
  name: string;
  size: number;
  seeders: number;
  leechers: number;
  times_completed?: number;
  small_descr?: string | null;
  poster?: string | null;
  promotion?: string | null;
  category_id?: number;
  sec_names?: string[];
  price?: number;
};

/** 种子行卡片（M3，移动端方案 §3）：<md 且 URL 未显式指定 view 时，
 *  table 自动落到行卡片（封面 + 两行标题 + 促销徽标 + 单行 mono 数字）。
 *  与桌面表格共用同一份 items（RSC 取数）；本组件只做展示分支，
 *  不动服务端分页、keyset 游标、count 采样与共享缓存键。
 *  促销徽标口径与桌面一致（torrents/promo.rs 唯一源 → promotionBadge）。 */

function SwipeRow({
  t,
  children,
}: {
  t: RowCardItem;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [working, setBusy] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => {
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!open) return;
    const bar = document.querySelector(".mobile-tabbar");
    const bottom = bar?.getBoundingClientRect().top ?? window.innerHeight;
    const row = toggle.current?.closest(".trow-swipe");
    if (row && row.getBoundingClientRect().bottom > bottom - 28) {
      row.scrollIntoView?.({ block: "center", behavior: "instant" });
    }
  }, [open]);
  const dl = useTorrentDownload(t.id, t.name, undefined, close);
  const busy = working || dl.busy;
  const { dict } = useI18n();
  const [offset, bind] = useSwipe(open, setOpen);
  const fail = (e: unknown) =>
    toast.error(
      e instanceof ApiError
        ? apiErrorMessage(dict, e)
        : dict.common.networkError,
      { requestId: e instanceof ApiError ? e.requestId : undefined },
    );
  async function bookmark() {
    setBusy(true);
    try {
      await api.put(`/api/v1/torrents/${t.id}/bookmark`, { on: true });
      toast.success(dict.torrents.bookmarked);
      close();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="trow-swipe" onKeyDown={e => {
      if (open && e.key === "Escape" && !dl.dialog) close();
    }}>
      <div
        className="trow-swipe__front"
        style={offset ? { transform: `translateX(${offset}px)` } : undefined}
        {...bind}
      >
        {children}
        <button
          type="button" className="trow-toggle" ref={toggle}
          aria-expanded={open} aria-controls={id}
          aria-label={`${dict.torrents.moreActions} · ${t.name}`}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "close" : "more"} size={19} />
        </button>
      </div>
      <div id={id} className="trow-swipe__acts" inert={!open}
        aria-hidden={!open}>
        <button type="button" className="trow-swipe__act"
          onClick={dl.download} disabled={busy}
          aria-label={dict.torrents.download}>
          <Icon name="download" size={20} />
          <span>{dict.torrents.download}</span>
        </button>
        <button type="button" className="trow-swipe__act is-fav"
          onClick={bookmark} disabled={busy}
          aria-label={dict.torrents.bookmark}>
          <Icon name="star" size={20} />
          <span>{dict.torrents.bookmark}</span>
        </button>
      </div>
      {dl.dialog}
    </div>
  );
}

export function TorrentRowCard({
  t,
  colors,
  hiddenCols,
  action,
}: {
  t: RowCardItem;
  colors?: Record<number, string>;
  /** E6：站点级列隐藏（数字条对应列隐藏即不渲染该 span） */
  hiddenCols?: Set<string>;
  action?: React.ReactNode;
}) {
  const { dict, currency } = useI18n();
  const hd = hiddenCols ?? new Set<string>();
  const d = dict.torrent;
  const promo = promotionBadge((t.promotion ?? null) as never);
  const cat = catColor(colors ?? {}, t.category_id);
  return (
    <SwipeRow t={t}>
    <Link
      href={`/torrent/${t.id}`}
      className="trow-card"
      style={{ ["--trow-cat" as string]: cat }}
      data-shj-hue={shjCatHue(cat)}
    >
      {/* 无海报时封面缩成 44×44 图标块（mobile-m3.css，UI 审查 #11）：
          --icon 修饰类由「有没有图」决定，与 PosterImage 的回退分支同口径。
          回退内容：有副分类名（如 FLUX）照常显示；没有就放唱片图标——
          此前是空字符串，块里什么都没有 */}
      {!hd.has("cover") && (
        <span
          className={`trow-card__cover${
            t.poster ? "" : " trow-card__cover--icon"
          }`}
          aria-hidden
        >
        <PosterImage
          src={t.poster}
          alt=""
          size="lg"
          className="h-full w-full"
          fallback={
            t.sec_names?.[0] ? (
              <span className="trow-card__cat">{t.sec_names[0]}</span>
            ) : (
              <Icon name="disc" size={18} />
            )
          }
        />
        {promo && (
          <Badge
            className="trow-card__promo"
            tone={promo.tone}
            variant={promo.variant}
          >
            {dict.promotion[promo.key]}
          </Badge>
        )}
        </span>
      )}
      <span className="trow-card__body">
        <span className="trow-card__title">{t.name}</span>
        <TorrentSpecs name={t.name} subsLabel={dict.works.chipSubs} max={3} />
        <span className="trow-card__meta">
          {t.small_descr || (t.sec_names ?? []).slice(0, 2).join(" · ")}
        </span>
        <span className="trow-card__nums num">
          {!!t.price && t.price > 0 && (
            <strong className="text-ink">{t.price} {currency}</strong>
          )}
          {!hd.has("size") && <span>{formatBytes(t.size)}</span>}
          {!hd.has("seeders") && (
            <span className="trow-card__seed">↑ {t.seeders}</span>
          )}
          {!hd.has("leechers") && (
            <span className="trow-card__leech">↓ {t.leechers}</span>
          )}
          {!hd.has("completed") && (
            <span className="trow-card__done">✓ {t.times_completed}</span>
          )}
        </span>
      </span>
    </Link>
    {action && <div className="px-3 pb-2">{action}</div>}
    </SwipeRow>
  );
}

/** 紧凑态行卡片列表：SSR 首帧渲染表格（useIsCompact fallback=桌面），
 *  挂载后 <md 切行卡片——与全站 use-media 纪律一致。 */
export function TorrentRowList({
  items,
  colors,
  hiddenCols,
  itemActions,
}: {
  items: RowCardItem[];
  colors?: Record<number, string>;
  /** E6 视图布局：站点级列隐藏（空集=全显示；行卡片消费数字/封面位） */
  hiddenCols?: Set<string>;
  itemActions?: Record<number, React.ReactNode>;
}) {
  const compact = useIsCompact();
  if (!compact) return null;
  return (
    <div className="trow-list">
      {items.map((t) => (
        <TorrentRowCard
          key={t.id}
          t={t}
          colors={colors}
          hiddenCols={hiddenCols}
          action={itemActions?.[t.id]}
        />
      ))}
    </div>
  );
}
