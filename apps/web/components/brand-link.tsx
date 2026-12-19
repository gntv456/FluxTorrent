"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { brandFits } from "@/lib/brand-collapse";

type Props = {
  brand: string;
  logo: string;
};

/** 顶栏站名（2026-12-19 从 layout.tsx 的 Header 抽出）：整词显示，或放不下时
 *  只留站标——不截成「FluxTor…」。判定见 lib/brand-collapse.ts。
 *
 *  从 Header（服务端组件）抽出来是因为量宽要用 ResizeObserver，必须是客户端
 *  组件。首绘按整词渲染（服务端不知道宽度），量完再收——与菜单折叠同一节奏。
 *
 *  M1 的 min-w-0 必须挂在 Link 上（truncate 的 span 是 nowrap 文本，flex 自动
 *  最小尺寸 = min-content 顶住不缩；实测 390px 溢出 13px）。 */
export function BrandLink({ brand, logo }: Props) {
  const rowRef = useRef<HTMLElement | null>(null);
  const linkRef = useRef<HTMLAnchorElement | null>(null);
  const slotRef = useRef<HTMLElement | null>(null);
  const rulerRef = useRef<HTMLSpanElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const measure = useCallback(() => {
    const link = linkRef.current;
    const slot = slotRef.current;
    const ruler = rulerRef.current;
    if (!link || !ruler) return;
    const row = link.parentElement;
    if (!row) return;
    const bar = row.getBoundingClientRect().width;
    const linkW = link.getBoundingClientRect().width;
    const slotW = slot ? slot.getBoundingClientRect().width : 0;
    // 菜单槽的保底宽 = 它的 CSS min-width 计算值（theme-tide.css 的 14rem）。
    // ⚠ 不能用槽的实际宽：槽是 flex:1，站名整词显示时槽很宽，拿它当保底会把
    // 「其实放得下」判成放不下（实测 1440@150% 被误收成站标）。
    const menuMin = slot ? parseFloat(getComputedStyle(slot).minWidth) || 0 : 0;
    // 整词显示时 Link 的自然宽 = 图标 + gap + 站名字宽
    const imgW = link.querySelector("img")?.getBoundingClientRect().width ?? 0;
    const cs = getComputedStyle(link);
    const gap = parseFloat(cs.columnGap || cs.gap) || 0;
    const brandFull = imgW + gap + ruler.getBoundingClientRect().width;
    // fixed = 行里除站名 Link 与菜单槽以外的一切（右侧按钮组、内边距、gap）。
    // linkW + slotW 是 flex 分给这两者的总和，不随站名显隐变化，所以 fixed 稳定。
    setCollapsed(!brandFits(bar, bar - linkW - slotW, menuMin, brandFull));
  }, []);

  const linkRefCb = useCallback(
    (el: HTMLAnchorElement | null) => {
      linkRef.current = el;
      const parent = el?.parentElement ?? null;
      rowRef.current = parent;
      slotRef.current =
        (parent?.querySelector(".mainmenu-slot") as HTMLElement | null) ??
        null;
      measure();
    },
    [measure],
  );

  useEffect(() => {
    measure();
    const row = rowRef.current;
    const ruler = rulerRef.current;
    if (!row) return;
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(row);
    if (ruler) ro.observe(ruler);
    const fonts = (document as Document & { fonts?: FontFaceSet })
      .fonts;
    let cancelled = false;
    fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [measure]);

  return (
    <Link
      ref={linkRefCb}
      href="/"
      prefetch={false}
      title={brand}
      className="flex min-w-0 max-w-[56%] shrink items-center
        gap-2 md:max-w-none"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={logo}
        alt=""
        width={44}
        height={44}
        className="h-10 w-10 shrink-0 object-contain md:h-11 md:w-11"
      />
      {/* 量尺：整词的自然宽（绝对定位 + max-content = 收缩包裹到整词宽），
          不显示、不可聚焦、对读屏不可见。图标与 gap 的宽并进 brandFull：
          Link 里三样是 flex 排的，量尺只要量「字」这一段。 */}
      <span
        ref={rulerRef}
        aria-hidden="true"
        className="brand-word-ruler pointer-events-none absolute h-px w-max
          overflow-hidden whitespace-nowrap font-display text-2xl"
      >
        {brand}
      </span>
      <span
        className="brand-word truncate font-display text-2xl text-ink"
        hidden={collapsed}
      >
        {brand}
      </span>
    </Link>
  );
}
