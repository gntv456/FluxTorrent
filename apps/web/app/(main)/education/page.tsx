import Link from "next/link";
import { notFound } from "next/navigation";
import type { TorrentListItem, TorrentPage } from "@fluxtorrent/domain-types";
import { ErrorPanel } from "@/components/ui/error-panel";
import { getDict } from "@/i18n/server";
import { fmt } from "@/i18n/config";
import { paged } from "@/lib/api-client";
import { normalizeError } from "@/lib/render-error";
import {
  colorMap, educationGradeOptions, getEducationSubjects, getSiteProfile,
} from "@/lib/site-profile";
import {
  EDUCATION_PATH, educationGrades, educationHref, educationScope,
} from "@/lib/nav-edu";
import { TorrentListViews } from "../torrents/_parts/llv";
import {
  LibraryPager,
  LibraryViewSwitch,
  toggleSort,
  withParamOn,
} from "../torrents/_parts/library-page-shell";
import { TorrentsColSettings } from "../torrents/_parts/tcs";
import {
  catNameMap, parsePageSize, parseView, type TorrentsSP,
} from "../torrents/_parts/torrents-utils";

export const dynamic = "force-dynamic";
/** 展示态缺省 = 卡片 × 20 条（本页自上线起的形态与条数，不随资源库的
 *  table 缺省走）；与资源库同款白名单，非法值由 parseView / parsePageSize 归一 */
const DEFAULT_VIEW = "card";
const DEFAULT_PAGE_SIZE = 20;
const FIELD = "min-h-11 min-w-0 rounded-md border border-line px-3 " +
  "bg-[var(--surface-card)] text-sm";

export default async function EducationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ dict }, profile, subjects, raw] = await Promise.all([
    getDict(), getSiteProfile(), getEducationSubjects(), searchParams,
  ]);
  const { roots, stages } = educationScope(
    profile.categories, profile.site_type,
  );
  if (!roots.length) notFound();
  const get = (key: string) => {
    const value = raw[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const stage = stages.find((c) => String(c.id) === get("stage"));
  const grades = educationGrades(educationGradeOptions(profile), stage);
  const grade = grades.find((g) => String(g.id) === get("grade_id"));
  const subject = subjects.find((s) => String(s.id) === get("sec_subject"));
  const page = get("p");
  // view / limit 是展示态，与学段/年级/科目同一份 sp：学段胶囊、搜索表单、
  // 翻页都从它出链接，换视图或条数时其余条件不丢。
  // 缺省值（卡片 / 20）不写进 URL，页面地址与改动前保持一致。
  const view = parseView(get("view") ?? DEFAULT_VIEW);
  const pageSize = parsePageSize(get("limit") ?? String(DEFAULT_PAGE_SIZE));
  const sp: TorrentsSP = {
    stage: stage && String(stage.id),
    grade_id: grade && String(grade.id),
    sec_subject: subject && String(subject.id),
    search: get("search")?.trim().slice(0, 100) || undefined,
    view: view === DEFAULT_VIEW ? undefined : view,
    limit: pageSize === DEFAULT_PAGE_SIZE ? undefined : String(pageSize),
    p: page && /^[1-9]\d{0,6}$/.test(page) ? page : undefined,
  };
  const hiddenCols = new Set(profile?.view_hidden?.columns ?? []);
  const catIcons = Object.fromEntries(
    (profile?.categories ?? [])
      .filter((c) => c.icon_key)
      .map((c) => [c.id, c.icon_key]),
  ) as Record<number, string>;
  const catNames = catNameMap(profile?.categories);
  const t = dict.nav;
  const stageLinks = [{ id: undefined, name: t.eduAllRes }, ...stages];
  let result: TorrentPage<TorrentListItem> | null = null;
  let error: unknown;
  try {
    result = await paged<TorrentListItem, TorrentPage<TorrentListItem>>(
      "/api/v1/torrents",
      {
        category_id: stage
          ? String(stage.id)
          : roots.map((c) => c.id).join(","),
        grade_id: grade?.id,
        sec_subject: subject?.id,
        search: sp.search,
        page: sp.p,
        limit: pageSize,
        alive: 0,
      },
    );
  } catch (e) {
    error = e;
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="brand-panel flex flex-wrap items-start
                          justify-between gap-3 px-5 py-5">
        <div>
          <h1 className="text-2xl font-bold">{t.eduRes}</h1>
          <p className="mt-1 text-sm text-sub">{t.eduIntro}</p>
        </div>
        <div className="flex flex-wrap gap-3 text-sm">
          {profile.modules.textbooks === true && (
            <Link href="/textbooks" className="text-link">
              {dict.textbooks.title}
            </Link>
          )}
          <Link href="/torrents" className="text-link">{t.library}</Link>
        </div>
      </section>
      <section className="brand-panel flex flex-col gap-3 p-4">
        {stages.length > 0 && (
          <nav aria-label={t.eduBrowse} className="flex flex-wrap gap-2">
            {stageLinks.map((entry) => {
              const selected = entry.id === stage?.id;
              return (
                <Link
                  key={entry.id ?? "all"}
                  prefetch={false}
                  href={educationHref({
                    stage: entry.id != null ? String(entry.id) : undefined,
                    search: sp.search,
                    sec_subject: sp.sec_subject,
                    view: sp.view,
                    limit: sp.limit,
                  })}
                  aria-current={selected ? "page" : undefined}
                  className={"inline-flex min-h-11 items-center rounded-full " +
                    "border border-line px-4 text-sm " + (selected
                      ? "bg-brand-soft font-semibold text-brand"
                      : "hover:bg-brand-soft")}
                >
                  {entry.name}
                </Link>
              );
            })}
          </nav>
        )}
        <form method="get" action={EDUCATION_PATH}
          className="flex flex-wrap items-end gap-3">
          {sp.stage && <input type="hidden" name="stage" value={sp.stage} />}
          {/* 展示态随表单走：点「搜索」是整页 GET，不带就退回缺省视图/条数 */}
          {sp.view && <input type="hidden" name="view" value={sp.view} />}
          {sp.limit && <input type="hidden" name="limit" value={sp.limit} />}
          <label className="grid min-w-0 flex-1 basis-52 gap-1 text-sm">
            {dict.torrents2.searchTitle}
            <input
              type="search"
              name="search"
              defaultValue={sp.search}
              maxLength={100}
              placeholder={dict.torrents2.keywordPh}
              className={FIELD}
            />
          </label>
          {grades.length > 0 && (
            <label className="grid min-w-0 gap-1 text-sm">
              {t.eduGrade}
              <select
                name="grade_id"
                defaultValue={sp.grade_id}
                className={FIELD}
              >
                <option value="">{t.eduAll}</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </label>
          )}
          {subjects.length > 0 && (
            <label className="grid min-w-0 gap-1 text-sm">
              {t.eduSubject}
              <select
                name="sec_subject"
                defaultValue={sp.sec_subject}
                className={FIELD}
              >
                <option value="">{t.eduAll}</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" className="brand-button min-h-11">
            {dict.torrents2.searchBtn}
          </button>
          {(sp.search || grade || subject) && (
            <Link
              href={educationHref({
                stage: sp.stage, view: sp.view, limit: sp.limit,
              })}
              className="text-link self-center text-sm"
            >
              {dict.torrents2.clearAll}
            </Link>
          )}
        </form>
      </section>
      {!result ? (
        <ErrorPanel
          error={normalizeError(error)}
          retryHref={educationHref(sp)}
        />
      ) : (
        <section className="flex flex-col gap-3">
          {/* 与保种区/拯救区同款工具条（列设置 + 视图切换 + 每页条数）；
              编排轴与官种开关关掉——本页没有作品聚合端点、官种走学段体系 */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-1"
          >
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="font-semibold">{stage?.name ?? t.eduAllRes}</h2>
              <span className="text-xs text-sub">
                {fmt(dict.torrents.total, { n: result.total_estimate })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {view === "table" && (
                <TorrentsColSettings
                  initialHidden={[]}
                  siteHidden={[...hiddenCols]}
                />
              )}
              <LibraryViewSwitch
                {...{ dict, sp, view, pageSize }}
                basePath={EDUCATION_PATH}
              />
            </div>
          </div>
          {result.items.length ? (
            <TorrentListViews
              {...{
                view, items: result.items, dict, sp,
                catIcons, hiddenCols, catNames,
              }}
              withParam={(s, k, v) => withParamOn(EDUCATION_PATH, s, k, v)}
              toggleSort={toggleSort}
              colors={colorMap(profile.categories)}
            />
          ) : (
            <p className="brand-panel px-4 py-8 text-center text-sm text-sub">
              {t.eduEmpty}
            </p>
          )}
          <LibraryPager
            dict={dict} basePath={EDUCATION_PATH} sp={sp}
            total={result.total_estimate} pageSize={pageSize}
          />
        </section>
      )}
    </div>
  );
}
