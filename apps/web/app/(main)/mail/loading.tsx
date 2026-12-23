import { getDict } from "@/i18n/server";
import { SkeletonBlock, SkeletonRows } from "@/components/ui/skeleton";

/** /mail 路由级加载态：管 RSC 流式窗口期；客户端首屏另有列表骨架。 */
export default async function Loading() {
  const { dict } = await getDict();
  return (
    <div className="flex flex-col gap-3">
      <span className="sr-only">{dict.ui.loadingList}</span>
      <SkeletonBlock height={44} label={dict.ui.loadingList} />
      <SkeletonRows rows={8} height={64} />
    </div>
  );
}
