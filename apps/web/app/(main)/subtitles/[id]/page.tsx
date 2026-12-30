import { notFound } from "next/navigation";
import Link from "next/link";
import { getDict } from "@/i18n/server";
import { requireModule } from "@/components/module-gate";
import { SubtitleDetailView } from "@/components/subtitle-detail-view";
import { subtitleFilters, subtitleQuery } from "@/lib/subtitle-filters";

export const dynamic = "force-dynamic";

/** 字幕详情页（0150 缺口1）：/subtitles/{id}——元数据/下载统计/修订版链 */
export default async function SubtitleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const gate = await requireModule("subtitles");
  if (gate) return gate;
  const { id } = await params;
  const sid = Number(id);
  if (!Number.isFinite(sid) || sid <= 0) notFound();
  const { dict } = await getDict();
  const sp = await searchParams;
  const query = subtitleQuery(subtitleFilters({
    get: key => typeof sp[key] === "string" ? sp[key] : null,
  }));
  return (
    <div className="flex flex-col gap-4">
      {/* 面包屑（2026-12-22 IA 二次收口）：详情页此前无回字幕区的入口 */}
      <nav
        className="flex flex-wrap items-center gap-1 text-sm text-sub"
        aria-label={dict.review.ariaBreadcrumb}
      >
        <Link href={`/subtitles${query}`} className="text-link hover:underline">
          {dict.subtitles.title}
        </Link>
        <span aria-hidden>›</span>
        <span className="text-body">{dict.subtitleDetail.title}</span>
      </nav>
      <h1 className="sr-only">{dict.subtitleDetail.title}</h1>
      <SubtitleDetailView sid={sid} query={query} />
    </div>
  );
}
