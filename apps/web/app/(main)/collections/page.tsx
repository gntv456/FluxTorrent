import Link from "next/link";
import { api } from "@/lib/api-client";
import { getDict } from "@/i18n/server";
import { ErrorPanel } from "@/components/ui/error-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { normalizeError } from "@/lib/render-error";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";

export const dynamic = "force-dynamic";

const CARD_CLS =
  "block rounded-xl border border-line bg-card p-4 " +
  "transition-transform hover:-translate-y-0.5";

interface CollectionItem {
  id: number;
  kind: string;
  name: string;
  descr: string | null;
  cover: string | null;
  count: number;
}

/** 合集/系列总览页（0157 阶段三聚合层）：
 *  kind=collection 策展合集 / kind=series 作品系列，卡片墙展示 */
export default async function CollectionsPage() {
  const { dict } = await getDict();
  let items: CollectionItem[] | null = null;
  let loadErr: unknown = null;
  try {
    items = await api.get<CollectionItem[]>("/api/v1/collections");
  } catch (e) {
    loadErr = e;
  }
  const t = dict.collections;

  return (
    <div className="flex flex-col gap-4">
      {/* 页头走 PageHeader（2026-12-22 IA 二次收口）：眉标口径与资源发现组
          其余一级页一致（首页 / 本页标题），此前是手画 h1 + 右侧副标题 */}
      <PageHeader
        eyebrow={`${dict.my.homeCrumb} / ${t.title}`}
        title={t.title}
        sub={t.subtitle}
      />
      {/* A3 四态：RSC 侧手写三态段落 → ErrorPanel / EmptyState / Skeleton */}
      {loadErr !== null && <ErrorPanel error={normalizeError(loadErr)} />}
      {loadErr === null && items === null && (
        <SkeletonRows rows={4} height={96} />
      )}
      {/* 2026-12-06 手机版审计：空合集页原先只有一句「暂无合集」，没有任何
          出口——用户停在死胡同里。给出回资源库的引导（文案与按钮类复用
          not-found 的现成键，零新增翻译）。 */}
      {loadErr === null && items !== null && items.length === 0 && (
        <EmptyState
          icon="info"
          title={t.empty}
          action={
            <Link href="/torrents" className="ui-btn ui-btn--primary">
              {dict.nav.library}
            </Link>
          }
        />
      )}
      <ul className="grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
        {(items ?? []).map((c) => (
          <li key={c.id} data-collection-id={c.id}>
            <Link
              href={`/collections/${c.id}`}
              className={CARD_CLS}
            >
              <div className="flex items-center justify-between">
                <b className="clamp2">{c.name}</b>
                <Badge
                  tone={c.kind === "series" ? "brand" : "warn"}
                  variant={c.kind === "series" ? "solid" : "soft"}
                >
                  {c.kind === "series" ? t.seriesTag : t.collectionTag}
                </Badge>
              </div>
              {c.descr && (
                <p className="mt-1 line-clamp-2 text-xs text-sub">{c.descr}</p>
              )}
              <p className="mt-2 text-xs text-sub">
                {t.countPrefix}
                {c.count}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
