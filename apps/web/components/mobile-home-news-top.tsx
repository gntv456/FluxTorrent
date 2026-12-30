"use client";

import { useId, useState } from "react";
import type { NewsItem } from "@/components/home-news-panel";
import { useI18n } from "@/i18n/client";

/** 手机通知条。展开后打开任一条都保留列表，让原生弹窗关闭时能归还焦点。 */
export function MobileNewsTop({
  news,
  onOpen,
}: {
  news: NewsItem[];
  /** 打开公告正文弹窗（父级持 modal 状态） */
  onOpen: (id: number) => void;
}) {
  const { dict } = useI18n();
  const t = dict.home2;
  const [showAll, setShowAll] = useState(false);
  const listId = useId();
  if (news.length === 0) return null;
  const head = news[0];
  return (
    <section className="mhome-news-top md:hidden">
      <h2 className="sr-only">{t.newsTitle}</h2>
      <button
        type="button"
        className="mhome-news-top__body"
        aria-haspopup="dialog"
        onClick={() => onOpen(head.id)}
      >
        <span className="mhome-news-top__badge max-w-1/3 truncate">
          {head.badge || t.newsBadge}
        </span>
        <b className="mhome-news-top__title">{head.title}</b>
      </button>
      {news.length > 1 && (
        <div className="mhome-news-top__head">
          <button
            type="button"
            className="min-h-11 px-2 text-link"
            aria-expanded={showAll}
            aria-controls={showAll ? listId : undefined}
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? dict.funbox.collapse : dict.review.allNews}{" "}
            <span aria-hidden="true">{showAll ? "⌃" : "›"}</span>
          </button>
        </div>
      )}
      {showAll && news.length > 1 && (
        <ul
          id={listId}
          className={
            "mhome-news-top__all order-3 flex min-w-0 flex-col gap-1 p-2"
          }
        >
          {news.slice(1).map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className="min-h-11 w-full text-left text-sm
                           text-link wrap-anywhere"
                aria-haspopup="dialog"
                onClick={() => onOpen(n.id)}
              >
                {n.badge ? `[${n.badge}] ` : ""}{n.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
