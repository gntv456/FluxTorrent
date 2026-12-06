"use client";

import { useEffect, useState, type RefObject } from "react";

/** 横滚容器「哪一侧还有内容被裁」（手机版审计 2026-12-06）。
 *
 *  手机上滚动条不可见，被裁的页签如果正好齐边（/medals 第 5 个露出 0px），
 *  用户看不出还能滑。本 hook 打两个标记到容器，配 CSS 画渐隐：
 *    data-scroll-edge="start" / "end"（可同时有，用空格分隔）
 *  滚到头标记自动消失——静态渐隐会把滚到底的末项也削暗，那是错的。
 *
 *  用法：const ref = useRef<HTMLElement>(null); useScrollEdge(ref); */
export function useScrollEdge(ref: RefObject<HTMLElement | null>) {
  const [edge, setEdge] = useState("");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      // 1px 容差：亚像素舍入会让 scrollLeft 停在 max-0.4
      const start = el.scrollLeft > 1;
      const end = el.scrollLeft < max - 1;
      const next = [start ? "start" : "", end ? "end" : ""]
        .filter(Boolean)
        .join(" ");
      setEdge((prev) => (prev === next ? prev : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    // 内容/容器尺寸变了（字体替换、折叠展开、转屏）要重算
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [ref]);
  return edge;
}
