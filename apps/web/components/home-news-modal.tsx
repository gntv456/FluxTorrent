"use client";

import { useEffect, useId, useRef } from "react";

import { useI18n } from "@/i18n/client";

/** 首页公告正文弹窗。
 *
 *  原先是 `<dialog className="home-news-modal" open>`——只写 `open` 是「常显」
 *  而不是「模态」：浏览器不给它 top-layer、不给 Esc 关闭、不圈焦点，读屏也
 *  拿不到模态语义。改成挂载时 `showModal()`、并监听原生 `close` 事件回写
 *  父级状态（否则 Esc 关掉后 `modal` 还留着，再点同一条不会重开）。
 *  样式类名沿用 layout.css 的 `.home-news-modal*`，外观不变。 */
export function HomeNewsModal({
  item,
  onClose,
}: {
  item: { title: string; body: string; badge?: string; date?: string };
  onClose: () => void;
}) {
  const t = useI18n().dict.home2;
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="home-news-modal"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <section className="home-news-modal__panel">
        <header className="home-news-modal__head">
          <div className="min-w-0 max-h-[30dvh] overflow-y-auto wrap-anywhere">
            <span>{item.badge || t.newsBadge}</span>
            {item.date && (
              <time className="ml-2 text-xs text-sub">{item.date}</time>
            )}
            <h2 id={titleId}>{item.title}</h2>
          </div>
          <button
            type="button"
            className="min-h-11 min-w-11 shrink-0"
            aria-label={t.closeModal}
            title={t.closeModal}
            onClick={() => ref.current?.close()}
          >
            ×
          </button>
        </header>
        {/* 视频内嵌（0190）：iframe/video 全宽 16:9 响应式（任意子代选择器） */}
        <div
          className={"home-news-modal__body wrap-anywhere overscroll-contain " +
            "[&_img]:max-w-full [&_img]:h-auto [&_pre]:overflow-x-auto " +
            "[&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto " +
            "[&_iframe]:block [&_iframe]:aspect-video " +
            "[&_iframe]:w-full [&_iframe]:max-w-full " +
            "[&_iframe]:border-0 [&_video]:w-full [&_video]:max-w-full"}
          dangerouslySetInnerHTML={{ __html: item.body }}
        />
      </section>
    </dialog>
  );
}
