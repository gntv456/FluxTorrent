import Link from "next/link";
import { notFound } from "next/navigation";
import { getPosts, getForums, getEmbedRules, getTopics } from "@/lib/data";
import { extractToc } from "@/components/forum-toc";
import { TopicModActions } from "@/components/forum-post-actions";
import { TopicTitleEdit } from "@/components/forum-title-edit";
import { ReplyBox } from "@/components/forum-reply-box";
import { TypeBadge, TagChip, MarkBadge } from "@/components/forum-bits";
import { Icon } from "@/components/icons";
import { TopicFavoriteButton } from "@/components/forum-vote";
import { PollWidget } from "@/components/forum-poll";
import { LotteryWidget } from "@/components/forum-lottery";
import { ReportTopicButton } from "@/components/forum-report";
import { FollowButton } from "@/components/forum-follow";
import { TopicSolvedToggle } from "@/components/forum-post-pin";
import { PostRow } from "./_parts/post-row";
import { TopicHeadMenu } from "./_parts/topic-head-menu";
import { TopicSideActions } from "./_parts/topic-side";
import { TopicSiblingList } from "./_parts/topic-sibling-list";
import { getDict } from "@/i18n/server";
import { requireModule } from "@/components/module-gate";
import { api, ApiError } from "@/lib/api-client";
import { fmt } from "@/i18n/config";

// 三栏栅格与两翼 sticky 复用论坛首页那套（.pting-forums/.fh-left/.fh-side
// + tp-* 帖子页专属块都在 forums-home.css；页面级导入作用域=本路由树）
import "@/app/styles/forums-home.css";

export const dynamic = "force-dynamic";

export default async function TopicPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ before?: string; reply_to?: string }>;
}) {
  const gate = await requireModule("forums");
  if (gate) return gate;
  const { id } = await params;
  const { before, reply_to } = await searchParams;
  const topicId = Number(id);
  const { dict, locale, currency } = await getDict();
  if (!Number.isFinite(topicId)) notFound();
  const detail = await getPosts(topicId, before ? Number(before) : undefined);
  if (!detail || detail.posts.length === 0) {
    // W-24 四态化：getPosts 把 404（主题不存在/无权）与后端故障一起吞成
    // null→notFound。404 走全站 404 页没错；但后端 5xx 也被当成 404 就
    // 误导用户「帖子没了」。二次探测区分：真 404 → notFound；后端故障
    // → throw 交给 app/error.tsx（EmptyState + reset 重试），不再误报 404。
    try {
      await api.get(`/api/v1/forums/topics/${topicId}`);
      notFound(); // 能读到主题但 posts 空 = 真 404
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) notFound();
      throw e; // 5xx/网络故障：走全站错误页（含重试）
    }
  }
  // 版主「移动到」下拉用：仅 can_mod 时才需要
  const forums = detail.can_mod ? await getForums() : [];
  // 视频内嵌白名单规则（0189）：开关关闭/失败 → 空数组，视频语法降级链接
  const embedRules = await getEmbedRules();
  const authId = detail.current_user_id ?? -1;
  // 楼中楼（0163）：?reply_to=N 定位目标楼（含楼中楼），供回复框显示徽标
  const replyToId = Number(reply_to) || null;
  const replyTarget = replyToId
    ? (detail.posts
        .flatMap((p) => [p, ...(p.replies ?? [])])
        .find((x) => x.id === replyToId) ?? null)
    : null;

  // 三栏（2026-11-12 机窝口径）：左=同版块帖子列表；右=赞藏回+本文目录。
  // 两路与上面互不依赖，并行取；失败/空 → 对应栏整块不渲染。
  const [siblings, firstPost] = await Promise.all([
    getTopics(detail.forum_id),
    Promise.resolve(detail.posts[0]),
  ]);
  const toc = firstPost ? extractToc(firstPost.body) : [];

  return (
    <div className="pting-forums tp-page">
      {/* 左栏：本版帖子（≤1024 随右栏一起收起，与论坛首页同断点） */}
      <div className="fh-left">
        <TopicSiblingList
          forumId={detail.forum_id}
          forumName={detail.forum_name}
          currentId={topicId}
          topics={siblings?.topics ?? []}
          dict={dict}
        />
      </div>

      {/* 中栏：标题/标记/挂件/楼层/回复（原单栏主体） */}
      <div className="tp-main flex flex-col gap-4">
      <div className="flex items-baseline gap-2">
        <Link href="/forums" className="text-sm text-sky">
          {dict.forums.backToForums}
        </Link>
        {detail.forum_name && (
          <Link
            href={`/forums/${detail.forum_id}`}
            className="text-sm text-sub hover:text-sky"
          >
            » {detail.forum_name}
          </Link>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-display text-2xl">
          {/* 标记=文字徽章（公告/置顶/精华/已解决0542）；锁定用锁图标 */}
          {detail.solved && (
            <span className="mr-2 inline-block align-[2px]">
              <MarkBadge kind="solved" label={dict.forumsPin.solved} />
            </span>
          )}
          {detail.notice && (
            <span className="mr-2 inline-block align-[2px]">
              <MarkBadge kind="notice" label={dict.forums.markNotice} />
            </span>
          )}
          {detail.sticky && (
            <span className="mr-2 inline-block align-[2px]">
              <MarkBadge kind="pin" label={dict.forums.markPin} />
            </span>
          )}
          {detail.digest && (
            <span className="mr-2 inline-block align-[2px]">
              <MarkBadge kind="ess" label={dict.forums.markEss} />
            </span>
          )}
          {detail.locked && (
            <Icon name="lock" size={15} className="mr-1 inline align-[-3px]" />
          )}
          <TypeBadge
            type={detail.topic_type}
            label={
              detail.topic_type
                ? (dict.forums.types as Record<string, string>)[
                    detail.topic_type
                  ]
                : undefined
            }
            className="mr-2 align-middle"
          />
          {detail.tags?.map((tg) => (
            <TagChip key={tg.id} tag={tg} className="mr-1 align-middle" />
          ))}
          {detail.title}
        </h1>
        {authId > 0 && (
          <TopicHeadMenu
            items={[
              <FollowButton
                key="follow" targetType="topic" targetId={topicId} showCount />,
              <TopicFavoriteButton
                key="fav" topicId={topicId} faved={detail.faved ?? false}
                favorites={detail.favorites ?? 0} />,
              <ReportTopicButton key="report" topicId={topicId} />,
              ...(detail.is_op || detail.can_mod
                ? [
                    <TopicTitleEdit key="title" topicId={topicId}
                      initialTitle={detail.title} />,
                  ]
                : []),
            ]}
          />
        )}
      </div>
      {/* 悬赏卡（0124）：bounty 且有赏金时展示；已采纳点出中选楼层 */}
      {detail.topic_type === "bounty" && (detail.bounty_spark ?? 0) > 0 && (
        <div
          className={`flex flex-wrap items-center gap-2 rounded-[var(--r-md)] border p-3 text-sm ${
            detail.bounty_status === "open"
              ? "border-coral bg-[var(--coral-soft)]"
              : "border-line bg-[var(--surface-card)]"
          }`}
        >
          <span aria-hidden className="text-lg">💰</span>
          <span className="font-bold text-ink">
            {detail.bounty_status === "open"
              ? dict.forums.bountyOpen
              : detail.bounty_status === "awarded"
                ? dict.forums.bountyAwarded
                : dict.forums.bountyRefunded}
          </span>
          <span className="num font-bold text-coral">
            {detail.bounty_spark} {currency}
          </span>
          {detail.bounty_status === "awarded" && detail.bounty_post_id && (
            <a href={`#p${detail.bounty_post_id}`}
              className="text-xs text-sky hover:underline">
              {dict.forums.bountyGoto}
            </a>
          )}
        </div>
      )}
      {/* 已解决切换（0542）：楼主/版主；并入版主工具行省独立块 */}
      {(detail.is_op || detail.can_mod) && (
        <TopicSolvedToggle topicId={topicId} solved={!!detail.solved} />
      )}
      {detail.can_mod && (
        <TopicModActions
          topicId={topicId}
          sticky={detail.sticky}
          locked={detail.locked}
          digest={detail.digest ?? false}
          notice={detail.notice ?? false}
          forums={forums.map((f) => ({ id: f.id, name: f.name }))}
        />
      )}
      {/* 投票挂件（0125）：poll 且有选项时渲染；楼主/版主可截止 */}
      {detail.topic_type === "poll" &&
        detail.poll &&
        detail.poll.options?.length >= 2 && (
          <PollWidget
            topicId={topicId}
            poll={detail.poll}
            canClose={detail.is_op || detail.can_mod}
          />
        )}
      {/* 抽奖挂件（0126）：lottery 且有数据时渲染；可提前开奖 */}
      {detail.topic_type === "lottery" && detail.lottery && (
        <LotteryWidget
          topicId={topicId}
          lottery={detail.lottery}
          currency={currency}
          canDraw={detail.is_op || detail.can_mod}
          isOp={detail.is_op}
        />
      )}
      {/* 长帖游标（NP 分页口径）：id < before 取上一窗口，链接翻页保 SSR */}
      {detail.has_more && detail.posts[0] && (
        <Link
          href={`/forums/topic/${topicId}?before=${detail.posts[0].id}`}
          className="rounded-[var(--r-md)] border border-line bg-[var(--surface-card)]
            px-4 py-2 text-center text-sm text-sky hover:border-sky"
        >
          {dict.forums.loadEarlier}
        </Link>
      )}
      {/* 主体/评论分离：首楼=楼主正文独立卡；其余楼层归「回复」段 */}
      <section className="tp-op-card">
        {detail.posts[0] && (
          <PostRow p={detail.posts[0]} i={0} detail={detail} op
            authId={authId} dict={dict} locale={locale}
            currency={currency} embedRules={embedRules} />
        )}
      </section>
      {detail.posts.length > 1 && (
        <section className="tp-replies">
          <h2 className="tp-replies__head">
            {fmt(dict.forums.repliesCount, {
              n: String(detail.posts.length - 1),
            })}
          </h2>
          <ol className="nexus-table">
            {detail.posts.slice(1).map((p, j) => (
              <li key={p.id}>
                <PostRow p={p} i={j + 1} detail={detail} authId={authId}
                  dict={dict} locale={locale} currency={currency}
                  embedRules={embedRules} />
              </li>
            ))}
          </ol>
        </section>
      )}
      {/* 回复框（锁定≠版主 / 无写权 → 提示条；reply_to 定向徽标在件内） */}
      {detail.locked && !detail.can_mod ? (
        <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-center text-sm text-sub">
          {dict.forums.lockedNoReply}
        </p>
      ) : detail.can_write ? (
        <ReplyBox
          topicId={topicId}
          replyTarget={replyTarget
            ? { id: replyTarget.id, username: replyTarget.username }
            : null}
        />
      ) : (
        <p className="rounded-[var(--r-md)] bg-sky-soft p-3 text-center text-sm text-sub">
          {dict.forums.noReplyPermission}
        </p>
      )}
      <span id="tp-reply-anchor" className="block" aria-hidden />
      </div>

      {/* 右栏：赞/藏/回 + 本文目录（交互在件内） */}
      <div className="fh-side">
        {firstPost && (
          <TopicSideActions firstPostId={firstPost.id} topicId={topicId}
            likes={firstPost.likes ?? 0} liked={firstPost.liked_by_me ?? false}
            canLike={authId > 0} faved={detail.faved ?? false} toc={toc}
            favorites={detail.favorites ?? 0} replyHref="#tp-reply-anchor"
            labels={dict.forums3} />
        )}
      </div>
    </div>
  );
}
