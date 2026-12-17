"use client";

import { useEffect, useMemo, useState } from "react";
import type { ShopItem } from "@fluxtorrent/domain-types";
import { useI18n } from "@/i18n/client";
import { dateLocale, fmt } from "@/i18n/config";
import { BuyButton } from "@/components/buy-button";
import { stackableAllowed } from "@/lib/domain/shop-stackable";
import {
  FramePreview, AnimatedAvatarPreview,
} from "@/components/frame-preview";

// 魔力商店目录（客户端）：按 kind 归 5 组 + 组内筛选 + 余额预判。
// 分组映射与图标是**前端常量**：新增 kind 只需补一行，未映射的落「其他」组，
// 不会再出现「14 种商品都叫站点特权」的老问题。

type Group = "upload" | "voucher" | "right" | "look" | "gift" | "other";

const GROUP_ORDER: Group[] = [
  "upload",
  "voucher",
  "right",
  "look",
  "gift",
  "other",
];

/** 装扮四类（0207b）：拥有后卡片转「已拥有/去佩戴」 */
const DRESSUP_KINDS = new Set([
  "avatar_frame",
  "animated_avatar",
  "rainbow_id",
  "rainbow_name",
]);

const KIND_GROUP: Record<string, Group> = {
  upload_credit: "upload",
  voucher_free: "voucher",
  voucher_neutral: "voucher",
  vip: "right",
  app_vip: "right",
  ad_free: "right",
  invite: "right",
  temp_invite: "right",
  rename_card: "right",
  makeup_card: "right",
  custom_title: "right",
  avatar_frame: "look",
  animated_avatar: "look",
  rainbow_id: "look",
  rainbow_name: "look",
  charity: "gift",
  gift_spark: "gift",
};

/** 图标是 UI 装饰（非文案），不进字典；未收录的 kind 用分组默认图 */
const KIND_ICON: Record<string, string> = {
  upload_credit: "📦",
  voucher_free: "🎟️",
  voucher_neutral: "🎫",
  vip: "👑",
  app_vip: "📱",
  ad_free: "🔕",
  invite: "✉️",
  temp_invite: "⏳",
  rename_card: "🏷️",
  makeup_card: "📌",
  custom_title: "💬",
  avatar_frame: "🖼️",
  animated_avatar: "✨",
  rainbow_id: "🌈",
  rainbow_name: "🪄",
  charity: "🤝",
  gift_spark: "🎁",
};
/** 时效类 SKU（0460）：卡片展示 config.days 天数徽标——「贵宾待遇没写
 *  多少天」的投诉即这组；天数由站长在道具管理 config.days 配 */
const DAYS_KINDS = new Set(["vip", "app_vip", "ad_free", "temp_invite"]);
const GROUP_ICON: Record<Group, string> = {
  upload: "📦",
  voucher: "🎟️",
  right: "👑",
  look: "🖼️",
  gift: "🎁",
  other: "🧩",
};

/** 时效类 SKU（0460）的天数徽标；天数由站长在道具管理 config.days 配 */
function daysBadgeOf(
  it: ShopItem,
  t: { daysBadge: string },
  fmt: (s: string, v: Record<string, string>) => string,
  num: (n: number) => string,
): string | null {
  const d = it.config?.days;
  return d == null || !DAYS_KINDS.has(it.kind)
    ? null
    : fmt(t.daysBadge, { n: num(d) });
}

/** 从商品名解析容量（解析失败只是不显示单价） */
function gbOf(name: string): number | null {
  const m = /(\d+(?:\.\d+)?)\s*GB/i.exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function ShopCatalog({
  items,
  balance,
}: {
  items: ShopItem[];
  /** 当前用户魔力余额；null = 未登录/取不到 → 不做预判，交给后端校验 */
  balance: number | null;
}) {
  const { dict, locale, currency } = useI18n();
  const t = dict.shop;
  const hints = t.hints as Record<string, string>;
  const [grp, setGrp] = useState<Group | null>(null);
  // 余额条本地镜像（0207b）：购买成功回调里减去花费，无需整页刷新
  const [bal, setBal] = useState(balance);
  useEffect(() => setBal(balance), [balance]);
  const num = (n: number) => n.toLocaleString(dateLocale(locale));
  // 已拥有的装扮 id 集合（0207b：卡片显示「已拥有/去佩戴」而非可点购买）
  const [ownedIds, setOwnedIds] = useState<Set<number>>(
    () => new Set(items.filter((i) => i.owned).map((i) => i.id)),
  );
  // 服务端刷新后 items 更新，本地「已拥有」集合必须跟随
  useEffect(() => {
    setOwnedIds(new Set(items.filter((i) => i.owned).map((i) => i.id)));
  }, [items]);
  const markBought = (it: ShopItem, total: number) => {
    setBal((b) => (b === null ? b : b - total));
    if (DRESSUP_KINDS.has(it.kind)) {
      setOwnedIds((s) => new Set(s).add(it.id));
    }
  };

  const grouped = useMemo(() => {
    const m = new Map<Group, ShopItem[]>();
    for (const it of items) {
      const g = KIND_GROUP[it.kind] ?? "other";
      (m.get(g) ?? m.set(g, []).get(g)!).push(it);
    }
    return GROUP_ORDER.filter((g) => m.has(g)).map((g) => ({
      g,
      list: m.get(g) as ShopItem[],
    }));
  }, [items]);
  // 组内单位价最低的一件 → 「单位最划算」角标
  const bestId = useMemo(() => {
    const up = items.filter((i) => i.kind === "upload_credit");
    let best: { id: number; unit: number } | null = null;
    for (const i of up) {
      const gb = gbOf(i.name);
      if (!gb) continue;
      const unit = i.price / gb;
      if (!best || unit < best.unit) best = { id: i.id, unit };
    }
    return best?.id ?? null;
  }, [items]);
  const groupLabel = (g: Group) => {
    const names = {
      upload: t.grpUpload,
      voucher: t.grpVoucher,
      right: t.grpRight,
      look: t.grpLook,
      gift: t.grpGift,
      other: t.grpOther,
    };
    return names[g];
  };
  const shown = grouped.filter((x) => !grp || x.g === grp);

  /** 首屏视觉锚点（决定三）：分类图标 + 已有头像框样张，全部是站内现有
   *  资产；没有位图时由 .gicon / FramePreview 的主题 CSS 兜底。
   *  FramePreview 与商品卡共用同一份 /avatar-frames 模块级缓存，无新请求。 */
  const anchorFrames = useMemo(
    () =>
      [...new Set(
        items
          .filter((i) => i.kind === "avatar_frame" && i.config?.frame_id != null)
          .map((i) => i.config?.frame_id as number),
      )].slice(0, 3),
    [items],
  );
  const card = (it: ShopItem) => {
    const g = KIND_GROUP[it.kind] ?? "other";
    const gb = it.kind === "upload_credit" ? gbOf(it.name) : null;
    const unit = gb ? Math.round(it.price / gb) : null;
    // 时效徽标（0460）：贵宾待遇/APP VIP/去广告/临时邀请显示「N 天」
    const days = daysBadgeOf(it, t, fmt, num);
    const owned = ownedIds.has(it.id);
    const short = bal !== null && bal < it.price;
    const soldOut = it.stock_left === 0;
    return (
      <article className="gcard" key={it.id}>
        {it.id === bestId && <span className="gcard-best">{t.bestValue}</span>}
        <div className="gcard-bd">
          <span className="gicon" data-group={g}>
            {it.kind === "animated_avatar" ? (
              <AnimatedAvatarPreview effect={it.config?.effect} />
            ) : (KIND_ICON[it.kind] ?? GROUP_ICON[g])}
          </span>
          <div className="txt">
            <h3>{it.name}</h3>
            {/* kind 人话（三语 userDetail.itemKindLabels）；gift_spark 的
                CURRENCY 占位与 hints 同口径换站点货币名；未收录回落大写原值 */}
            <span className="kind">
              {(
                dict.userDetail.itemKindLabels[it.kind] ?? it.kind.toUpperCase()
              ).replace("CURRENCY", currency)}
            </span>
            {hints[it.kind] && (
              <span className="hint">
                {fmt(hints[it.kind], { magic: currency })}
              </span>
            )}
          </div>
          {it.kind === "avatar_frame" && it.config?.frame_id != null && (
            <FramePreview frameId={it.config.frame_id} />
          )}
        </div>
        <div className="gcard-ft">
          <div className="pricetag">
            <b>{num(it.price)}</b>
            <span>{currency}</span>
          </div>
          {unit !== null && <span className="unit">{`${num(unit)} /GB`}</span>}
          {days !== null && <span className="unit">{days}</span>}
          {it.stock_left != null && it.stock_left > 0 && (
            <span className="unit is-short">
              {t.stockLeft.replace("{n}", num(it.stock_left))}
            </span>
          )}
          <div className="acts">
            {owned ? (
              <a href="/dressup"
                className="btn btn-sm btn-ghost whitespace-nowrap"
              >
                {t.ownedGoWear}
              </a>
            ) : soldOut ? (
              <button type="button" disabled className="btn btn-sm">
                {t.soldOut}
              </button>
            ) : (
              <BuyButton
                itemId={it.id}
                unitPrice={it.price}
                featured={it.id === bestId}
                stackable={stackableAllowed(it.kind, it.config?.stackable)}
                affordable={!short}
                shortBy={
                  short && bal !== null
                    ? fmt(t.shortBy, { n: num(it.price - bal) })
                    : null
                }
                balance={bal} gift={it.kind === "gift_spark"}
                onBought={(total) => {
                  markBought(it, total);
                  // P0：买券后「我的券」面板此前只在 mount 取一次，不刷新 ⇒
                  // 玩家看不到券 → 以为没扣钱 → 再买一次，余额白扣两份。
                  window.dispatchEvent(
                    new CustomEvent("flux:voucher-bought"),
                  );
                }}
              />
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="pgtools">
        <div className="tide-tabs shop-tabs" role="tablist">
          <button type="button" role="tab" className="tide-tab"
            aria-selected={grp === null} onClick={() => setGrp(null)}
          >
            {t.all} {items.length}
          </button>
          {grouped.map((x) => (
            <button key={x.g} type="button" role="tab" className="tide-tab"
              aria-selected={grp === x.g} onClick={() => setGrp(x.g)}
            >
              {groupLabel(x.g)} {x.list.length}
            </button>
          ))}
        </div>
        {/* 分类图标 + 头像框样张：首屏视觉锚点（装饰性，不参与筛选语义） */}
        <div className="shop-decor ml-auto flex flex-wrap items-center gap-1.5" aria-hidden>
          {grouped.map((x) => (
            <span key={x.g} className="gicon" data-group={x.g}>
              {GROUP_ICON[x.g]}
            </span>
          ))}
          {anchorFrames.map((id) => (
            <FramePreview key={id} frameId={id} size={42} />
          ))}
        </div>
      </div>

      {shown.map((x) => (
        <section className="brand-panel" key={x.g}>
          <div className="brand-panel__head">
            <h2>{groupLabel(x.g)}</h2>
            <span className="text-xs text-sub">
              {fmt(t.groupCount, { n: x.list.length })}
            </span>
          </div>
          <div className="shop-grid">{x.list.map(card)}</div>
        </section>
      ))}
    </div>
  );
}
