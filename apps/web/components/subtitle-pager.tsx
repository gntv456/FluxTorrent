"use client";

import { useI18n } from "@/i18n/client";

/** 字幕区分页条（A7：count 同谓词，翻页不重叠）。
 *  从 subtitle-board.tsx 拆出（300 行门禁）。 */

export function SubtitlePager({
  page,
  pages,
  total,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const { dict: { common } } = useI18n();
  const window: number[] = [];
  const lo = Math.max(1, page - 2);
  const hi = Math.min(pages, lo + 4);
  for (let i = lo; i <= hi; i++) window.push(i);
  return (
    <nav className="subtitle-pager mt-2 flex flex-wrap items-center
      justify-center gap-2 text-sm">
      <button
        aria-label={common.prevPage}
        type="button"
        className="btn2"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        ‹
      </button>
      {window.map((p) => (
        <button
          key={p}
          aria-current={p === page ? "page" : undefined}
          aria-label={common.pageX.replace("{n}", String(p))}
          type="button"
          className={p === page ? "btn" : "btn2"}
          onClick={() => onPage(p)}
        >
          {p}
        </button>
      ))}
      <button
        aria-label={common.nextPage}
        type="button"
        className="btn2"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        ›
      </button>
      <span className="text-sub">
        {total} · {page}/{pages}
      </span>
    </nav>
  );
}
