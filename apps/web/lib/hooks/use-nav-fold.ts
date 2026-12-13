"use client";

/** 顶栏一级菜单的宽度测量（2026-12-13）。算术在 lib/nav-overflow.ts。
 *
 *  为什么需要一份「量尺」：被收起的项不在顶栏里渲染，量不到它的自然宽度；
 *  而要决定收几个，又得先知道每一项多宽。所以把全部一级标签另渲染成一条
 *  看不见的尺子（纯 <span>，不是链接：没有可聚焦元素，aria-hidden 对读屏不可见），
 *  专门用来读宽度。尺子与真实菜单同字体、同内边距，量出来的就是真实宽度。
 *
 *  ⚠ 首绘会闪一下，这是已知且暂不处理的：服务端不知道视口宽度，SSR 只能
 *  把一级项全铺出来；页面第一次可见（React 把流式内容从 display:none 的
 *  占位里搬出来）到本 hook 量宽之间，顶栏是溢出的。2026-12-13 实测
 *  日文/英文在 1024–1200px 下可见 3–34 帧（约 0.2–0.5s），随后收成收纳态。
 *  试过在菜单后紧跟一段内联脚本、首次绘制前先量一遍：脚本确实赶得上
 *  （MutationObserver 能在 reveal 的同一帧打上标记），但**在 React 管理的
 *  DOM 上加属性会破坏水合**——实测日文@1024 冒 119 条 hydration 告警，
 *  React 放弃修补、顶栏卡在「末尾两项被藏、却没进『更多』」的中间态，
 *  「保种区」「发布」两个入口直接消失。已撤回，不在本 hook 之外动 DOM。
 *  要根治只能让服务端知道宽度（如把上次量到的项数存 cookie 供 SSR 用），
 *  属于另一批。
 *
 *  什么时候重量：容器变宽/变窄（ResizeObserver）、导航项或语言变了（deps）、
 *  字体加载完成（web font 晚到会让首帧量得偏小 ⇒ 少收 ⇒ 仍然溢出）。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { foldCount } from "@/lib/nav-overflow";

export type FoldMeasure = {
  /** 需要从末尾收起几个一级项 */
  fold: number;
  /** 挂在量尺 <ul> 上 */
  measureRef: (el: HTMLElement | null) => void;
  /** 挂在真实菜单 <ul class="mainmenu"> 上 */
  menuRef: (el: HTMLElement | null) => void;
};

export function useNavFold(deps: unknown[]): FoldMeasure {
  const measureEl = useRef<HTMLElement | null>(null);
  const menuEl = useRef<HTMLElement | null>(null);
  const [fold, setFold] = useState(0);

  const measure = useCallback(() => {
    const ruler = measureEl.current;
    const menu = menuEl.current;
    // 两个 ref 都挂上才有意义；只挂上一个时保持现值
    if (!ruler || !menu) return;
    const labels = Array.from(ruler.children) as HTMLElement[];
    if (labels.length < 2) {
      setFold(0);
      return;
    }
    const widths = labels.map((el) => el.getBoundingClientRect().width);
    const cs = getComputedStyle(menu);
    const gap = parseFloat(cs.columnGap || cs.gap) || 0;
    // 可用宽度 = 菜单所在的那个 flex 子项（min-w-0 flex-1）的宽度
    const available = menu.parentElement?.clientWidth ?? menu.clientWidth;
    setFold(foldCount(widths, available, gap));
  }, []);

  const measureRef = useCallback(
    (el: HTMLElement | null) => {
      measureEl.current = el;
      measure();
    },
    [measure],
  );
  const menuRef = useCallback(
    (el: HTMLElement | null) => {
      menuEl.current = el;
      measure();
    },
    [measure],
  );

  useEffect(() => {
    measure();
    const menu = menuEl.current;
    const ruler = measureEl.current;
    if (!menu) return;
    // jsdom（单测环境）没有 ResizeObserver：首测已经做过，这里只是不监听。
    // 真实浏览器都有，不做特性分支以外的处理。
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(menu.parentElement ?? menu);
    if (ruler) ro.observe(ruler);
    // web font 晚到：加载完重量一次
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    let cancelled = false;
    fonts?.ready.then(() => {
      if (!cancelled) measure();
    });
    return () => {
      cancelled = true;
      ro.disconnect();
    };
    // deps 由调用方给出（导航项、语言）；measure 自身是稳定的
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { fold, measureRef, menuRef };
}
