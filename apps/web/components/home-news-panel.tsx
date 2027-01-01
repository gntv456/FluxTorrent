"use client";

import { useI18n } from "@/i18n/client";
import { HomeNewsPoster } from "@/components/home-news-poster";

/** 首页「社区新鲜事」桌面面板（从 home-sections.tsx 按域拆出，给它腾行数）。
 *
 *  手机端另有紧凑形态（mobile-home-news-top.tsx 的头条卡，置顶在首屏），
 *  这一支是桌面的原样：斜纹头 + 海报位 + 头条摘要 + 公告列表。 */

export interface NewsItem {
  id: number;
  title: string;
  body: string;
  badge: string;
  date: string;
}

/** 正文已由 API 清洗。预览只输出文本，保留段落间隔，避免把实体再转义一层。 */
function preview(html: string) {
  const entities: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " ",
  };
  const text = html
    .replace(/<\/?(?:p|br|li|div|h[1-6]|td|tr)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, name) => entities[name])
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(text);
  return chars.length > 160 ? `${chars.slice(0, 160).join("")}…` : text;
}

export function HomeNewsPanel({
  items,
  onOpen,
  brand,
}: {
  items: NewsItem[];
  /** 打开公告正文弹窗 */
  onOpen: (id: number) => void;
  /** 站点品牌名（海报署名）：跟随 site_name（站长后台可改），
   *  由 HomeSections 从 RSC 的 profile.brand 贯通进来；
   *  缺省回落字典 brand（FluxTorrent）保客户端独用时仍有值 */
  brand?: string;
}) {
  const { dict } = useI18n();
  const t = dict.home2;
  const [headline, ...rest] = items;
  if (!headline) return null;
  const plain = preview(headline.body);
  return (
    <section className="brand-panel home-news">
      <header className="brand-panel__head brand-panel__head--ribbon">
        <h2>
          <span aria-hidden="true">📣</span> {t.newsTitle}
        </h2>
      </header>
      <div className="home-news__body">
        <HomeNewsPoster
          brand={brand || dict.common.brand}
          items={rest.slice(0, 3).map((n) => ({ id: n.id, title: n.title }))}
          /* 2027 元旦活动海报：活动结束后置空（或删掉此行）即回落品牌占位 */
          posterUrl="/backgrounds/home-news-newyear2027.jpg"
        />
        <div className="home-news__content min-w-0 wrap-anywhere">
          <article className="home-news__summary">
            <strong>{headline.title}</strong>
            {plain && <p>{plain}</p>}
            <div className="home-news__summary-footer flex flex-wrap
                            items-center gap-2">
              <button
                type="button"
                className="brand-button"
                aria-haspopup="dialog"
                onClick={() => onOpen(headline.id)}
              >
                {t.viewNews}
              </button>
              <time className="text-xs text-sub">{headline.date}</time>
            </div>
          </article>
          {rest.length > 0 && (
            <div
              role="group"
              aria-label={t.moreNews}
              className="home-news__list"
            >
              {rest.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className="home-news__item min-h-11"
                  aria-haspopup="dialog"
                  onClick={() => onOpen(n.id)}
                >
                  {n.badge && (
                    <span className="home-news__badge max-w-1/3 truncate">
                      {n.badge}
                    </span>
                  )}
                  <strong>{n.title}</strong>
                  <time className="shrink-0">{n.date}</time>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
