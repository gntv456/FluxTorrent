import { SkeletonBlock, SkeletonRows } from "@/components/ui/skeleton";
import { getDict } from "@/i18n/server";
import "./preserve-stage.css";

/** 保种路由流式骨架：压缩后的列表优先结构（头 → 订阅 → 列表），不伪造数字。 */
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
      <SkeletonBlock height={72} label={dict.preserve.title} />
      <SkeletonBlock height={76} label={dict.preserve.rssTitle} />
      <div
        className="preserve-resources preserve-skeleton-list"
        aria-hidden="true"
      >
        <SkeletonRows rows={6} height={60} />
      </div>
    </div>
  );
}
