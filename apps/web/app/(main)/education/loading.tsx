import { getDict } from "@/i18n/server";
import { SkeletonBlock, SkeletonRows } from "@/components/ui/skeleton";

/** app/(main)/education 路由级加载态：RSC 流式入口——首屏先出骨架
 *  （筛选条 + 列表），数据到位后替换。 */
export default async function Loading() {
  const { dict } = await getDict();
  const t = dict.nav.eduRes;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="font-display text-2xl">{t}</h1>
      <SkeletonBlock height={56} label={t} />
      <SkeletonRows rows={10} />
    </div>
  );
}
