"use client";

import { useRef, type ReactNode } from "react";
import { useScrollEdge } from "@/lib/hooks/use-scroll-edge";

/** 资源库手机端工具行（列设置 / 视图切换 / 每页条数）的横滚外壳
 *  （2026-12-17 UI 审查 #8）。
 *
 *  390 宽下这一行内容 428px，右侧的「每页 N 条」被切掉一角。滚动条按既有
 *  设计隐藏（torrent-list.css），但被裁的那一侧没有任何提示。包一层挂
 *  ref，用全站同一个 use-scroll-edge 给容器打 data-scroll-edge，渐隐由
 *  torrent-list.css 画（手法同勋章页签 / 首页快捷条 / 设置页导航）。
 *  只在 <768 生效——桌面端这行放得下，不裁。 */
export function TorrentsToolbarRow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const edge = useScrollEdge(ref);
  return (
    <div
      ref={ref}
      className="torrents-toolbar flex items-center gap-3"
      data-scroll-edge={edge || undefined}
    >
      {children}
    </div>
  );
}
