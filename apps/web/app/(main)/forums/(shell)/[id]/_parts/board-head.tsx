/**
 * 版块页中栏头部（2026-11-13 三栏改版从 page 拆出，300 行门禁）：
 * 返回链接 + 版块名 + 关注按钮 + 排序/类型筛选胶囊组。
 * 全 SSR 链接切换（不引客户端状态），qs 基由调用侧传入保持
 * sort/tag/type 互不丢失。
 *
 * 2026-12-15 站长：「论坛板块这里好浪费空间，要主要显示帖子」。手机端
 * （<md）按原结构渲染是五行：返回链接、版块名（24px）、筛选胶囊、关注按钮
 * （被胶囊挤到下一行）、再接版主栏——工具条到首帖实测 357px。现手机端换成
 * 两行紧凑结构；桌面（md 及以上）原样不动。两套外壳都在 DOM 里、按断点
 * 二选一显示，共用同一组链接，不引客户端状态：
 *   第一行  ← 版块名 …………………… ＋关注      （返回与版块名并成一个链接）
 *   第二行  [最新|热门] [全部|公告|置顶|精华]    （两组胶囊同一行）
 */

import Link from "next/link";
import { FollowButton } from "@/components/forum-follow";
import { TagChip, type TagChipData } from "@/components/forum-bits";
import type { Dict } from "@/i18n/zh-CN";
import { fmt } from "@/i18n/config";

export function BoardHead({
  forumId,
  forumName,
  sort,
  type,
  qs,
  dict,
}: {
  forumId: number;
  forumName?: string | null;
  sort: string;
  type: string | undefined;
  /** 链接 query 基：见 page.tsx 的 qs()（换 sort/type 保留其余参数） */
  qs: (over: Record<string, string | undefined>) => string;
  dict: Dict;
}) {
  const pill =
    "inline-flex overflow-hidden rounded-full border border-line";
  const pillItem = (on: boolean | undefined) =>
    `px-3 py-1 text-xs font-bold transition ${
      on
        ? "bg-[var(--sky-soft)] text-[var(--sky-text)]"
        : "text-sub hover:text-[var(--sky-text)]"
    }`;
  /* 手机端紧凑版把胶囊的左右内边距收到 8px：两组（2 + 4 个）要在
     366px 里同一行放下。实测 10px 时合计 370px、差 4px 放不下会折行；
     8px 时 354px。桌面仍是上面的 px-3。 */
  const pillItemSm = (on: boolean | undefined) =>
    pillItem(on).replace("px-3", "px-2");
  const name = forumName ?? fmt(dict.forums.boardTitle, { id: forumId });

  /* 排序切换（0116）：SSR 链接，不引入客户端状态 */
  const sortPill = (item: typeof pillItem) => (
    <div className={pill}>
      <Link
        href={`/forums/${forumId}${qs({ sort: "new" })}`}
        aria-current={sort === "new" ? "true" : undefined}
        className={item(sort === "new")}
      >
        {dict.forums.sortNew}
      </Link>
      <Link
        href={`/forums/${forumId}${qs({ sort: "hot" })}`}
        aria-current={sort === "hot" ? "true" : undefined}
        className={item(sort === "hot")}
      >
        {dict.forums.sortHot}
      </Link>
    </div>
  );
  /* 类型筛选：样图那一行有「公告/置顶/精华」三档，本站
     topic_type 只有 bounty/poll/lottery，没有公告类型 ⇒ 只做
     置顶/精华两档（有列可依），不为装饰徽章凭空加字段。 */
  const typePill = (item: typeof pillItem) => (
    <div className={pill}>
      {(
        [
          [undefined, dict.forums.filterAll],
          ["notice", dict.forums.filterNotice],
          ["sticky", dict.forums.filterSticky],
          ["digest", dict.forums.filterDigest],
        ] as [string | undefined, string][]
      ).map(([val, label]) => (
        <Link
          key={val ?? "all"}
          href={`/forums/${forumId}${qs({ type: val })}`}
          aria-current={type === val ? "true" : undefined}
          className={item(type === val)}
        >
          {label}
        </Link>
      ))}
    </div>
  );

  return (
    <>
      {/* 桌面（md 及以上）：原结构 */}
      <div className="hidden flex-col gap-2 md:flex">
        <Link href="/forums" className="text-sm text-[var(--sky-text)]">
          {dict.forums.backToForums}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b className="font-display text-2xl">{name}</b>
          <div className="flex items-center gap-2">
            <FollowButton targetType="forum" targetId={forumId} showCount />
            {sortPill(pillItem)}
            {typePill(pillItem)}
          </div>
        </div>
      </div>
      {/* 手机（<md）：两行紧凑版 */}
      <div className="flex flex-col gap-1.5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/forums"
            className="fh-bhead__back min-w-0 truncate text-[1.0625rem]"
          >
            {name}
          </Link>
          <FollowButton targetType="forum" targetId={forumId} />
        </div>
        <div className="fh-bhead__pills flex items-center gap-1.5">
          {sortPill(pillItemSm)}
          {typePill(pillItemSm)}
        </div>
      </div>
    </>
  );
}


/** 标签筛选行（0123，2026-11-13 随三栏改版从 page 拆出）：
 *  SSR 链接切换，选中项 outline 高亮 + 「全部」清除筛选。 */
export function BoardTagRow({
  forumId,
  tagDict,
  tag,
  qs,
  dict,
  noHit,
}: {
  forumId: number;
  tagDict: TagChipData[];
  tag: number | undefined;
  qs: (over: Record<string, string | undefined>) => string;
  dict: Dict;
  /** 选中标签且无命中时的空态文案（调用侧：topics.length === 0） */
  noHit?: boolean;
}) {
  if (tagDict.length === 0) return null;
  return (
    <>
      {noHit && (
        <p className="py-6 text-center text-sm text-sub">
          {dict.forums.tagNoHit}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
      <Link
        href={`/forums/${forumId}${qs({ tag: undefined })}`}
        aria-current={!tag ? "true" : undefined}
        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
          !tag
            ? "border-[var(--sky)] bg-[var(--sky-soft)] text-[var(--sky-text)]"
            : "border-line text-sub hover:text-[var(--sky-text)]"
        }`}
      >
        {dict.forums.tagAll}
      </Link>
      {tagDict.map((t) =>
        tag === t.id ? (
          <Link
            key={t.id}
            href={`/forums/${forumId}${qs({ tag: undefined })}`}
            aria-current="true"
            className={
              "rounded-full outline outline-2 outline-offset-1 " +
              "outline-sky"
            }
            title={dict.forums.tagClear}
          >
            <TagChip tag={t} />
          </Link>
        ) : (
          <Link
            key={t.id}
            href={`/forums/${forumId}${qs({ tag: String(t.id) })}`}
            className="rounded-full opacity-70 transition hover:opacity-100"
          >
            <TagChip tag={t} />
          </Link>
        ),
      )}
      </div>
    </>
  );
}
