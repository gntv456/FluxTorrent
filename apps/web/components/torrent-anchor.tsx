"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMediaQuery } from "@/lib/hooks/use-media";
import type { Dict } from "@/i18n/zh-CN";

/** 移动端锚点条（设计稿 §5/§6 td-anchor）：sticky 吸顶横向 Tab——
 *  简介 / 文件 / 字幕 / 评论，点击平滑滚动至对应折叠卡并自动展开；
 *  滚动时 IntersectionObserver 高亮当前区块（可见集取文档序最靠前）。
 *  仅 ≤768 渲染（本地完善版样图 MD 帧含锚点条；桌面导航角色由右信息栏
 *  承担）；SSR 首帧桌面态返回 null，与 FoldMobile 同 hydration 纪律
 *  （宁可首帧少渲染一版，不冒服务端/客户端 markup 不一致的风险）。
 *  断点与共享 useIsCompact（<767，喂底 Tab/吸底条一大票组件）解耦：
 *  M6.3 定过 768 整档保留头部操作区，锚点是附加导航不重回该死区。
 *
 *  RSC 瘦身（2026-11-11）：本组件是 client 边界，此前收整本 Dict——
 *  整本字典被序列化进 /torrent/{id} flight payload（131KB，占 60%）。
 *  锚点条只用 5 枚文案，改为切片 prop（调用侧传 pick 出的对象）。 */
export type AnchorDict = Pick<
  Dict["torrent"],
  "descrTitle" | "filesTitle" | "commentsTitle" | "anchorNav"
> &
  Pick<Dict["subtitles"], "panelTitle">;

export function TorrentAnchorBar({
  descr,
  files,
  subtitles,
  comments,
  dict,
}: {
  /** 简介折叠卡是否渲染（sectOn + 有正文） */
  descr: boolean;
  /** 文件数；null = 文件卡不渲染（无文件或节被隐藏） */
  files: number | null;
  /** 字幕面板是否渲染 */
  subtitles: boolean;
  /** 评论数；null = 评论区隐藏（徽标仅在有评论时显示） */
  comments: number | null;
  dict: AnchorDict;
}) {
  // 本地完善版口径 ≤768（样图 MD 帧）：不借共享 useIsCompact（<767）
  const compact = useMediaQuery("(max-width: 768px)", false);
  // items 组装在组件内（page.tsx 只传标志位）：不动详情页行数基线
  const items = useMemo(() => {
    const { descrTitle, filesTitle, commentsTitle } = dict;
    const subTitle = dict.panelTitle;
    const out: { id: string; label: string; count?: number }[] = [];
    if (descr) out.push({ id: "td-sec-descr", label: descrTitle });
    if (files) out.push({ id: "td-files", label: filesTitle, count: files });
    if (subtitles) out.push({ id: "td-sec-subtitles", label: subTitle });
    if (comments !== null) {
      out.push({
        id: "td-sec-comments",
        label: commentsTitle.replace(/\s*\(?\{n\}\)?/, ""),
        count: comments,
      });
    }
    return out;
  }, [descr, files, subtitles, comments, dict]);

  const [on, setOn] = useState<string | null>(null);
  const vis = useRef<Set<string>>(new Set());
  const bar = useRef<HTMLElement>(null);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [bottom, setBottom] = useState(129);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)", false);

  useEffect(() => {
    const nav = bar.current;
    if (!nav) return;
    const layout = nav.closest<HTMLElement>(".td-layout");
    const header = document.querySelector<HTMLElement>(".tide-header");
    const measure = () => {
      const top = header?.offsetHeight ?? 72;
      setBottom(top + nav.offsetHeight);
      layout?.style.setProperty("--td-header-h", `${top}px`);
      layout?.style.setProperty("--td-anchor-h", `${nav.offsetHeight}px`);
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(measure) : null;
    observer?.observe(nav);
    if (header) observer?.observe(header);
    const cancel = () => clearTimeout(retry.current);
    window.addEventListener("wheel", cancel);
    window.addEventListener("touchstart", cancel);
    window.addEventListener("keydown", cancel);
    return () => {
      cancel();
      observer?.disconnect();
      layout?.style.removeProperty("--td-anchor-h");
      layout?.style.removeProperty("--td-header-h");
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchstart", cancel);
      window.removeEventListener("keydown", cancel);
    };
  }, [compact, items.length]);

  // 以吸顶条下缘为阅读起点，避免前一张卡片的尾部抢占高亮。
  useEffect(() => {
    if (!compact || items.length === 0) return;
    vis.current = new Set();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) vis.current.add(e.target.id);
          else vis.current.delete(e.target.id);
        }
        const first = items.find((i) => vis.current.has(i.id));
        setOn(first ? first.id : null);
      },
      { rootMargin: `-${bottom + 6}px 0px -40% 0px` },
    );
    for (const it of items) {
      const el = document.getElementById(it.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [compact, items, bottom]);

  // WebView 偶尔中止平滑滚动。只补偿最后一次定位，用户手动滚动即让位。
  const jump = (id: string) => {
    clearTimeout(retry.current);
    const el = document.getElementById(id);
    if (!el) return;
    if (el instanceof HTMLDetailsElement && !el.open) el.open = true;
    setOn(id);
    el.scrollIntoView({
      behavior: reduced ? "instant" : "smooth", block: "start",
    });
    if (reduced) return;
    retry.current = setTimeout(() => {
      const margin =
        parseFloat(getComputedStyle(el).scrollMarginTop || "0") || 0;
      const offset = el.getBoundingClientRect().top - margin;
      if (Math.abs(offset) > 40) {
        el.scrollIntoView({ behavior: "auto", block: "start" });
      }
    }, 700);
  };

  if (!compact || items.length === 0) return null;
  return (
    <nav ref={bar} className="td-anchor" aria-label={dict.anchorNav}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          className={`td-anchor__tab${on === it.id ? " is-on" : ""}`}
          aria-current={on === it.id ? "true" : undefined}
          aria-controls={it.id}
          onClick={() => jump(it.id)}
        >
          {it.label}
          {it.count ? (
            <span className="td-anchor__num num">{it.count}</span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}
