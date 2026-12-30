"use client";

import { useEffect, useRef, useState } from "react";
import { TorrentBookmark } from "@/components/torrent-bookmark";
import { Icon } from "@/components/icons";
import { useMediaQuery } from "@/lib/hooks/use-media";

/** 种子详情底部固定操作条（M3，方案 §4）：<md 显示
 *  收藏 / 复制链接 / 下载种子（44px）。评论输入聚焦时隐藏让位键盘
 *  （监听 focusin/focusout + visualViewport 高度收缩双保险）。
 *  按钮本体复用桌面既有组件语义：这里只做条与布局，具体动作用
 *  现有客户端 API（download/收藏走 props 注入的回调）。 */

export function TorrentMobileActionBar({
  torrentId,
  onDownload,
  busy,
  onCopyLink,
  labels,
}: {
  torrentId: number;
  onDownload: () => void;
  busy: boolean;
  onCopyLink: () => void;
  labels: { copy: string; download: string };
}) {
  const compact = useMediaQuery("(max-width: 767px)", false);
  const [hidden, setHidden] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!compact || typeof ResizeObserver === "undefined") return;
    const tabs = document.querySelector(".mobile-tabbar");
    if (!tabs) return;
    const observer = new ResizeObserver(() => {
      const h = tabs.getBoundingClientRect().height;
      bar.current?.style.setProperty("--pt-tabs", `${h}px`);
    });
    observer.observe(tabs);
    return () => observer.disconnect();
  }, [compact]);
  const lastVV = useRef<number | null>(null);

  useEffect(() => {
    if (!compact) return;
    // 键盘弹出判定：visualViewport 高度收缩 >25%（比 focusin 更可靠，
    // 蓝牙键盘/外接屏 focus 不误隐藏）
    const vv = window.visualViewport;
    if (!vv) return;
    lastVV.current = vv.height;
    const onResize = () => {
      const prev = lastVV.current;
      lastVV.current = vv.height;
      if (prev === null) return;
      setHidden(vv.height < prev * 0.75);
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, [compact]);

  if (!compact) return null;
  return (
    <div
      ref={bar}
      id="td-actionbar"
      className="td-actionbar"
      style={hidden ? { transform: "translateY(120%)" } : undefined}
      data-tid={torrentId}
    >
      <TorrentBookmark mobile />
      <button
        type="button"
        aria-label={labels.copy}
        className="td-actionbar__btn"
        onClick={onCopyLink}
      >
        <Icon name="copy" size={18} />
      </button>
      <button
        type="button"
        className="td-actionbar__btn is-primary"
        disabled={busy}
        aria-busy={busy}
        onClick={onDownload}
      >
        {labels.download}
      </button>
    </div>
  );
}
