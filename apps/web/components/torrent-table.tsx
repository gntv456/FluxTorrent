import Link from "next/link";
import type { TorrentListItem } from "@fluxtorrent/domain-types";
import type { PreserveItem } from "@/lib/data";
import { promotionBadge } from "@/lib/format";
import { getDict } from "@/i18n/server";
import {
  byId,
  catColor,
  dictName,
  getTorrentDicts,
} from "@/lib/site-profile";
import { dateLocale } from "@/i18n/config";
import { TorrentActions } from "@/components/torrent-actions";
import { TorrentNums } from "@/components/torrent-table-nums";
import { BatchCheckbox } from "@/components/torrent-batch";
import { Icon } from "@/components/icons";
import { PosterImage } from "@/components/poster-image";
import {
  aliveText,
  approvalCls,
  CatBlock,
  CoverFallback,
  promoCls,
  promoTitle,
  remaining,
  tagStyle,
} from "@/components/torrent-table-badges";

/** 保种区行（/preserve 下发的同构行：id 键为 torrent_id） */
type PreserveRowAlias = PreserveItem;

/** 促销行高亮（同类站口径：免费=浅蓝系、2x=暖黄系；色值走 promo 令牌） */
function promoRowBg(promo: string | null | undefined): string | undefined {
  if (promo === "free" || promo === "x2free") return "var(--promo-free-bg)";
  if (promo === "x2" || promo === "x2half") return "var(--promo-x2-bg)";
  return undefined;
}

/** NP 口径行级语义类（DOM 契约，六维阶段三）：油猴脚本/爬虫按类定位行状态。
 *  pro_free/pro_2x/pro_50%/pro_free2up 与 NexusPHP torrents.php 同名同义；
 *  叠加时取「免」优先（与促销徽标 KIND_RANK 的高优先级一致）。 */
function promoSemanticClass(
  promo: string | null | undefined,
): string | undefined {
  switch (promo) {
    case "x2free":
      return "pro_free pro_2up";
    case "free":
      return "pro_free";
    case "x2half":
      return "pro_50pct pro_2up";
    case "x2":
      return "pro_2up";
    case "half":
      return "pro_50pct";
    case "p30":
      return "pro_30pct";
    default:
      return undefined;
  }
}

/**
 * 种子表行（同类站 torrents.php 行结构复刻）：
 * 类型色块 | 封面 46px（media_info.poster 外链，无图回退类型色块）
 * | 标题三行（主标题[置顶/新] → 促销状态+剩余时间紧跟种子名 → 副题链 → 标签·发布者）
 * | 评论/存活/大小/做种/下载/完成 | 行为（下载 + ⋮ 下拉：收藏/编辑/删除）。
 * id 字段：资源库行是 t.id，保种区行是 t.torrent_id（adaptId 兼容两种来源）。
 */
async function TorrentTr({
  t,
  extra,
  selectable,
  catIcons,
  hiddenCols,
}: {
  t: TorrentListItem | PreserveRowAlias;
  /** 行尾附加列（保种区的认领人/认领按钮）；渲染在数字列后、行为列前 */
  extra?: React.ReactNode;
  /** 列表页批量下载：首列渲染选择框（表格视图专用，保种区等复用方不传） */
  selectable?: boolean;
  /** 分类图标键（0166）：site-profile categories 下发；缺省回落首字色块 */
  catIcons?: Record<number, string>;
  /** E6 视图布局：站点级列隐藏（空集=全显示；title/选择/行为列不进集合） */
  hiddenCols?: Set<string>;
}) {
  const icons = catIcons ?? {};
  const hd = hiddenCols ?? new Set<string>();
  const { dict, locale } = await getDict();
  const dicts = await getTorrentDicts();
  const catNames = byId(dicts.categories);
  const id = "torrent_id" in t ? t.torrent_id : t.id;
  const promo = promotionBadge(
    (t.promotion as TorrentListItem["promotion"]) ?? null,
  );
  const now = Date.now();
  const age = now - new Date(t.created_at).getTime();
  const ageDays = Math.floor(age / 86400000);
  const alive = aliveText(ageDays, dict.torrents);
  const isNew = age < 3 * 86400000; // 「新」标：3 天内（NP new 标同数量级）
  const left = remaining(t.promotion_ends_at, now, (d, h) =>
    dict.torrent.timeLeftDH.replace("{d}", String(d)).replace("{h}", String(h)),
  );
  // C2：绝对结束时刻（本地时区直显；无截止为 null）——与 left 合成徽标 tooltip
  const endsAt = t.promotion_ends_at
    ? new Date(t.promotion_ends_at).toLocaleString(dateLocale(locale))
    : null;
  // 0424：角标内嵌紧凑剩余（22H / 77D；已另由 torrents-left 行展示完整口径）
  const leftCompact = t.promotion_ends_at
    ? (() => {
        const ms = new Date(t.promotion_ends_at).getTime() - now;
        if (ms <= 0) return null;
        const h = Math.ceil(ms / 3600000);
        const d = Math.floor(h / 24);
        return h >= 48 ? d + "D" : h + "H";
      })()
    : null;
  const rowBg = promoRowBg(t.promotion);
  const subtitle = t.small_descr || "";
  // DOM 契约（NP 口径）：pro_* 促销态 + 断种/官种行级标记
  const semanticCls = [
    promoSemanticClass(t.promotion),
    t.seeders === 0 ? "torrent-dead" : undefined,
    t.official ? "torrent-official" : undefined,
    t.sticky ? "torrent-sticky" : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <tr
      data-torrent-id={id}
      className={semanticCls || undefined}
      style={rowBg ? { background: rowBg } : undefined}
    >
      {selectable && (
        <td className="torrents-td-ck">
          <BatchCheckbox id={id} />
        </td>
      )}
      {/* 类型（0166：分类图标默认套，站长后台 icon_key 可替换；空键回落首字色块） */}
      {!hd.has("cat") && <td className="torrents-td-cat">
        <CatBlock
          ico={icons[t.category_id]}
          name={catNames[t.category_id]}
          color={catColor(dicts.colors, t.category_id)}
        />
      </td>}
      {/* 封面（同类站 46px 外链图；无图/挂图回退类型色块底 + 唱片图标） */}
      {!hd.has("cover") && <td className="torrents-td-cover">
        <Link href={`/torrent/${id}`} aria-hidden tabIndex={-1}>
          <PosterImage
            src={t.poster}
            alt=""
            size="sm"
            className="torrents-cover"
            fallback={
              <CoverFallback color={catColor(dicts.colors, t.category_id)} />
            }
          />
        </Link>
      </td>}
      {/* 标题（同类站三行结构） */}
      <td className="torrents-td-title">
        <div className="torrents-title">
          {t.sticky && (
            <span className="torrents-pin" title={dict.torrent.sticky}>
              <Icon name="pin" size={13} />
            </span>
          )}
          <Link
            href={`/torrent/${id}`}
            className="torrents-name"
            title={t.name}
          >
            <b>{t.name}</b>
          </Link>
          {isNew && (
            <span className="torrents-new">{dict.torrents.newTag}</span>
          )}
          {/* 审核状态徽标：待审(0)/审核通过(1)/被拒(2)/暂缓(4) 每颗种都显示
              （保种区等复用方行类型无此字段，in 收窄容错） */}
          {"approval_status" in t &&
            (t.approval_status === 0 ||
              t.approval_status === 1 ||
              t.approval_status === 2 ||
              t.approval_status === 4) && (
              <span className={approvalCls(t.approval_status)}>
                {t.approval_status === 0
                  ? dict.torrents.statusPending
                  : t.approval_status === 1
                    ? dict.torrents.statusApproved
                    : t.approval_status === 2
                      ? dict.torrents.statusRejected
                      : dict.torrents.statusHeld}
              </span>
            )}
          {/* 促销状态 + 剩余时间：紧跟种子名（同类站口径）。
              C2（同类站对标 2026-10-16）：tooltip 附绝对结束时刻——
              「Free 77D」只答剩余，悬停补「到什么时候」 */}
          {promo && (
            <span
              className={`${promoCls(promo.key)} torrents-promo--text`}
              title={promoTitle(dict.promotion[promo.key], left, endsAt)}
            >
              {/* 0424 同类站对标：剩余时长内嵌角标（Free22H 口径）——
                  角标自身即携带时效信息，悬停才补绝对截止时刻 */}
              {dict.promotion[promo.key]}
              {leftCompact && (
                <b className="torrents-promo-left">{leftCompact}</b>
              )}
            </span>
          )}
          {left && <span className="torrents-left">剩余 {left}</span>}
        </div>
        {/* 副题链：学段 · 媒介 · 版本 · 小备注 */}
        {((t.sec_names?.length ?? 0) > 0 || subtitle) && (
          <div className="torrents-subtitle" title={subtitle}>
            {(t.sec_names ?? []).slice(0, 3).join(" · ")}
            {subtitle
              ? `${(t.sec_names?.length ?? 0) > 0 ? " · " : ""}${subtitle}`
              : ""}
          </div>
        )}
        {/* 第三行：标签在前、发布者在后（同类站标签色块 + 上传者口径） */}
        <div className="torrents-meta">
          <span className="torrents-tags">
            {t.official && (
              <span className="torrents-tag torrents-tag--official">
                {dict.torrents.officialTag}
              </span>
            )}
            {t.sticky && (
              <span className="torrents-tag torrents-tag--sticky">
                {dict.torrent.sticky}
              </span>
            )}
            {/* 用户标签徽标（0159 P1）：随行回显 ≤3 个 + 溢出计数，
                消费字典样式列（与论坛 TagChip 同口径）。
                过滤 official 类（kind==='official'）：官种身份已由上方
                t.official 的「官方」chip 单独表达，避免同一行重复显示
                「官方」+「官种」两个官方类标记（2026-11-09）。 */}
            {(t.tags ?? [])
              .filter((b) => b.kind !== "official")
              .slice(0, 3)
              .map((b) => (
                <span
                  key={b.id}
                  className="torrents-tag torrents-tag--user"
                  style={tagStyle(b)}
                >
                  {b.name}
                </span>
              ))}
            {(t.tags ?? []).filter((b) => b.kind !== "official").length >
              3 && (
              <span
                className="torrents-tag torrents-tag--user torrents-tag--more"
                title={(t.tags ?? [])
                  .filter((b) => b.kind !== "official")
                  .slice(3)
                  .map((b) => b.name)
                  .join(" / ")}
              >
                +{(t.tags ?? []).filter(
                  (b) => b.kind !== "official",
                ).length - 3}
              </span>
            )}
          </span>
          {t.anonymous ? (
            <span className="text-sub">{dict.torrent.anonymous}</span>
          ) : (
            <span className="torrents-uploader">{t.owner_name ?? "—"}</span>
          )}
          <span className="torrents-meta-date">
            {new Date(t.created_at).toLocaleDateString(dateLocale(locale))}
          </span>
        </div>
      </td>
      <TorrentNums
        t={t}
        hd={hd}
        aliveTitle={dict.torrents.alive}
        alive={alive}
      />
      {extra}
      {/* 行为列：下载 + ⋮ 下拉（收藏/编辑/删除，同类站 staff 菜单口径） */}
      <td className="torrents-td-actions">
        <TorrentActions
          torrentId={id}
          torrentName={t.name}
          price={"price" in t ? (t.price ?? 0) : 0}
        />
      </td>
    </tr>
  );
}

export { TorrentTr, promoSemanticClass };
