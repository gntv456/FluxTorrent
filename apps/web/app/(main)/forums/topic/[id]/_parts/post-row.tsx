/**
 * 论坛楼层行（2026-09-23 从 topic/[id]/page.tsx 拆出，行数门禁 300）：
 * NP 经典双栏 —— 左栏作者卡（头像/用户名链接/等级/佩戴勋章/楼层号/入站时间），
 * 右栏正文与操作行（时间·编辑标记·中选标记·悬赏采纳·打赏·点赞·编辑删除）。
 * Server component：无 hooks，全部数据由 page.tsx 预取。
 *
 * 2026-10-19 改版（用户要求）：**正文在上，其余全沉到楼层底部条**——
 * 原左栏作者卡（头像/等级/勋章/入站）+ 时间/编辑标记/中选标记 + 全部
 * 操作 + 楼层号收进一条 `post-foot`，正文独占整行宽度。`<td>` 从两个
 * 合并成一个（表头本就没有列语义，`colSpan` 也不需要）。
 */
import Link from "next/link";
import { MedalIcon } from "@/components/medal-icon";
import { Icon } from "@/components/icons";
import { MarkdownRenderer } from "@/components/forum-markdown";
import { hasBBCode, renderBBCode } from "@/lib/bbcode";
import { PostActions } from "@/components/forum-post-actions";
import { PostPinToggle } from "@/components/forum-post-pin";
import { PostReplies } from "./post-replies";
import {
  PostVoteBar,
  BountyAcceptButton,
  PostTipButton,
} from "@/components/forum-vote";
import type { Post, TopicDetail } from "@fluxtorrent/domain-types";
import type { Dict } from "@/i18n/server";
import { dateLocale, fmt } from "@/i18n/config";
import type { Locale } from "@/i18n/config";

/** 楼层正文双路渲染（好学迁移帖是 NP BBCode 口径）：
 *  含 BBCode 标签走 BBCode 渲染器（React 节点，XSS 天然免疫），
 *  否则维持 forum-markdown 的 markdown-lite。与 Wiki/种子简介同口径。 */
function PostBody({
  body,
  embedRules,
}: {
  body: string;
  embedRules: import("@/lib/data-forum").EmbedRule[] | null;
}) {
  if (hasBBCode(body)) {
    return (
      <div className="text-ink whitespace-pre-wrap">{renderBBCode(body)}</div>
    );
  }
  return <MarkdownRenderer source={body} embedRules={embedRules} />;
}

/** 长类名提常量（行宽门禁 ≤80）。
 *  2026-12-03 降噪改版：操作钮统一图标化静音小钮（QUIET），文本进 title，
 *  悬停才显色——此前一排彩色胶囊（回复/编辑/打赏/点赞）抢过正文。
 *  楼层号升到右上角常驻（楼层区分主锚点），底部条只留作者+时间+徽章。 */
const FOOT =
  "mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 " +
  "border-t border-line pt-2 text-xs text-sub";
/** 静音操作钮：灰描边小圆钮，hover 显主色（点赞激活态由组件内部覆盖）。
 *  文字色用 text-sub 而不是 text-sub/70（2026-12-18 HIG 对比度审查）：
 *  text-sub 七成透明压白底只有 2.9:1，低于 4.5 的可读下限。与底部条的时间/
 *  等级同为次级色，「比正文淡」的层级不变，只是不再比邻居更淡一档。 */
const QUIET =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full " +
  "border border-transparent px-1.5 text-sub transition " +
  "hover:border-line hover:bg-[var(--surface-sunken)] " +
  "hover:text-[var(--tone-brand)]";
const REPLY_BTN = QUIET;
/** 底部条里的作者头像（比原左栏 56px 收小，横排不吃高度） */
const FOOT_AVATAR =
  "flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden " +
  "rounded-[var(--r-sm)] border border-line bg-[var(--surface-sunken)]";

export function PostRow({
  p,
  i,
  detail,
  authId,
  dict,
  locale,
  currency,
  embedRules = null,
  op = false,
}: {
  p: Post;
  i: number;
  detail: TopicDetail;
  authId: number;
  dict: Dict;
  locale: Locale;
  currency: string;
  /** 视频内嵌白名单规则（0189）：null = 未启用 */
  embedRules?: import("@/lib/data-forum").EmbedRule[] | null;
  /** 首楼（楼主正文卡）：不渲染置顶钮/置顶徽章 */
  op?: boolean;
}) {
  const canPin =
    !op && p.user_id !== null &&
    (detail.is_op || detail.can_mod);
  return (
    <article
      id={`p${p.id}`}
      className={
        "align-top" +
        (p.pinned
          ? " tp-post--pinned"
          : op
            ? ""
            : " tp-post")
      }
    >
      {p.pinned && (
        <p className="tp-post__pinbadge" aria-label={dict.forumsPin.pinned}>
          📌 {dict.forumsPin.pinnedFloor}
        </p>
      )}
      <div className="p-3">
        {/* 正文（独占整行宽） */}
        <PostBody body={p.body} embedRules={embedRules} />

        {/* 楼层底部条：内容以外的一切都收在这里 */}
        <div className={FOOT}>
          {/* 作者簇：头像 + 用户名 + 等级 + 勋章 + 入站 */}
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={FOOT_AVATAR}>
              {p.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={p.avatar_url}
                  alt={p.username ?? ""}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              ) : p.username ? (
                <span className="text-xs font-bold text-deep">
                  {p.username.slice(0, 1)}
                </span>
              ) : (
                <Icon name="user" size={14} />
              )}
            </span>
            {p.user_id ? (
              <Link
                href={`/users/${p.user_id}`}
                className="font-bold text-[var(--tone-brand)] hover:underline"
              >
                {p.username}
              </Link>
            ) : (
              <span className="font-bold text-[var(--tone-brand)]">
                {p.username ?? dict.torrent.anonymous}
              </span>
            )}
            {p.class_name && (
              <span className="text-xs font-bold text-sub">{p.class_name}</span>
            )}
            {p.worn_medals && p.worn_medals.length > 0 && (
              <span className="flex flex-wrap gap-1">
                {p.worn_medals.slice(0, 5).map((m) => (
                  <span key={m.name} className="medal-chip" title={m.name}>
                    {m.asset_ref ? (
                      <MedalIcon src={m.asset_ref} size={14} title={m.name} />
                    ) : (
                      <b className="text-xs text-ink">{m.name.slice(0, 1)}</b>
                    )}
                  </span>
                ))}
              </span>
            )}
            {p.author_joined_at && (
              <span className="text-xs text-fainter">
                {dict.forums.joinedShort}
                {new Date(p.author_joined_at).toLocaleDateString(
                  dateLocale(locale),
                )}
              </span>
            )}
          </span>

          <span>
            {new Date(p.created_at).toLocaleString(dateLocale(locale))}
          </span>
          {p.edited_at && (
            <span className="italic">
              已由 #{p.edited_by} 编辑于{" "}
              {new Date(p.edited_at).toLocaleString(dateLocale(locale))}
            </span>
          )}
          {/* 中选楼层标记（0124）：楼主采纳的回复 */}
          {detail.bounty_post_id === p.id && (
            <span
              className={
                "rounded-full bg-[var(--coral-soft)] " +
                "px-2 py-0.5 font-bold text-[var(--danger-text)]"
              }
            >
              ✓ {dict.forums.bountyPicked}
            </span>
          )}
          {/* 悬赏未决 + 我是楼主 + 这层不是首帖：显示采纳按钮 */}
          {detail.topic_type === "bounty" &&
            detail.bounty_status === "open" &&
            detail.is_op &&
            i > 0 &&
            p.user_id !== authId && (
              <BountyAcceptButton
                topicId={detail.topic_id}
                postId={p.id}
                spark={detail.bounty_spark ?? 0}
                currency={currency}
              />
            )}
          {/* 回复该楼（0163 楼中楼）：带 ?reply_to= 跳定向回复框（匿名楼不渲染） */}
          {p.user_id && (
            <Link
              href={`/forums/topic/${detail.topic_id}?reply_to=${p.id}`}
              className={REPLY_BTN}
              title={dict.forums.submitReply}
              aria-label={dict.forums.submitReply}
            >
              <span aria-hidden="true">↩</span>
              <span className="max-sm:hidden">{dict.forums.submitReply}</span>
            </Link>
          )}
          {/* 置顶（0542）：楼主/版主；首楼不渲染 */}
          {canPin && (
            <PostPinToggle postId={p.id} pinned={!!p.pinned} canPin={canPin} />
          )}
          {/* 编辑/删除（2026-09-23 用户要求：编辑放在赞前面）：
              PostActions 用 display:contents 融入本操作行 */}
          {(detail.can_mod || p.user_id === authId) && p.body !== "……" && (
            <PostActions
              postId={p.id}
              canMod={detail.can_mod}
              isSelf={p.user_id === authId}
              initialBody={p.body}
            />
          )}
          {authId > 0 && (
            <span className="flex items-center gap-1">
              {/* 打赏（0127）：非本人的楼都可打赏（匿名楼 user_id 为空不渲染） */}
              {p.user_id && p.user_id !== authId && (
                <PostTipButton
                  postId={p.id}
                  tips={p.tips ?? 0}
                  tipCount={p.tip_count ?? 0}
                  currency={currency}
                />
              )}
              <PostVoteBar
                postId={p.id}
                likes={p.likes ?? 0}
                liked={p.liked_by_me ?? false}
              />
            </span>
          )}
        </div>
        {/* 楼层号（2026-12-03）：右上角常驻，楼层区分主锚点 */}
        <span className="tp-post__floor num" aria-hidden="true">
          {fmt(dict.forums.floor, { n: i + 1 })}
        </span>
        {/* 楼中楼（0163）：挂在所属顶层楼下的回复，缩进浅底展示
            （2026-12-03 渲染拆 post-replies.tsx，本件守行数门禁） */}
        <PostReplies
          replies={p.replies ?? null}
          dict={dict}
          locale={locale}
          embedRules={embedRules}
        />
      </div>
    </article>
  );
}
