import { SkeletonRows } from "@/components/ui/skeleton";
import { PreserveRssPanel } from "@/components/preserve-rss-panel";
import { getDict } from "@/i18n/server";
import "./preserve-stage.css";

/** 保种路由流式骨架：与真实首屏同宽，不闪跳；不伪造动态数字。 */
export default async function Loading() {
  const { dict } = await getDict();
  const t = dict.common;
  return (
    <div
      className="preserve-page"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">{t.pageLoading}</span>
      <div className="preserve-stage">
        <section className="preserve-hero" aria-hidden="true">
          <div className="preserve-hero__intro preserve-skeleton-intro">
            <h1 className="preserve-hero__title">{dict.preserve.title}</h1>
            <p className="preserve-hero__lede">{dict.preserve.subtitle}</p>
            <i />
            <i />
          </div>
          <div className="preserve-pulse preserve-skeleton-pulse">
            <i />
            <i />
            <i />
          </div>
        </section>
        <div
          className="preserve-flow preserve-skeleton-flow"
          aria-hidden="true"
        >
          <i />
          <i />
          <i />
        </div>
      </div>
      <div
        className="preserve-resources preserve-skeleton-list"
        aria-hidden="true"
      >
        <i />
        <SkeletonRows rows={6} height={60} />
      </div>
      <PreserveRssPanel />
    </div>
  );
}
