"use client";

import { formatBytes } from "@/lib/format";
import { relTime } from "@/lib/rel-time";
import { useState } from "react";
import { Fold } from "@/components/torrent-detail-parts";
import { GroupSubscribeButton } from "@/components/group-subscribe-button";
import { CommentDeleteButton } from "@/components/comment-delete-button";
import { CommentLikeButton } from "@/components/comment-like-button";
import { CommentReplyButton } from "@/components/comment-reply-button";
import { EmptyState } from "@/components/ui/empty-state";
import { dateLocale, type Locale } from "@/i18n/config";
import type {
  DetailBlocksDict,
  GroupDict,
} from "@/components/torrent-detail-dict";
import type { TorrentComment } from "@fluxtorrent/domain-types";
import { Badge } from "@/components/ui/badge";
import { CommentsLoadMore } from "@/components/torrent-comments-more";

/** 种子详情页交互区块（按域拆自 page.tsx，数据装载留在 page.tsx） */
/** 详情扩展数据（/detail 接口；descr/MediaInfo/views 等非列表字段） */
export interface TorrentDetailExt {
  descr: string | null;
  numfiles: number;
  thanks_count: number;
  bookmark_count: number;
  last_action: string | null;
  views: number;
  price: number;
  purchased: boolean;
  is_owner: boolean;
  /** 是否已收藏/已感谢（详情个人段；收藏与感谢按钮初始态） */
  bookmarked?: boolean;
  thanked?: boolean;
  /** 动态属性（B2 六类型）：kind → { dict_id, name, label, values[] } */
  sections?: Record<
    string,
    {
      dict_id: number | null;
      name: string;
      label: string;
      sort: number;
      field_type?: string;
      values?: string[];
    }
  >;
  /** MediaInfo 全文（发布表单录入）；推荐位回显（0184 编辑表单） */
  mediainfo?: string | null;
  pos_state?: number;
  pos_state_until?: string | null;
  pick_type?: number;
  /** 豆瓣/TMDB 回显 + H&R 分成开关（对齐发布页回显初值） */
  douban_id?: string | null;
  tmdb_id?: string | null;
  tmdb_url?: string | null;
  hr_punish_publisher?: boolean;
}

/** 聚合组（0069）：同一资源的多个版本 */
export interface GroupInfo {
  group: { id: number; name: string; descr: string | null } | null;
  subscribed?: boolean; // P-583：已订阅（匿名 false）；订阅按钮初始态
  items: Array<{
    id: number;
    name: string;
    small_descr: string | null;
    size: number;
    seeders: number;
    leechers: number;
    times_completed: number;
    official: boolean;
    current: boolean;
    /** 多版本分槽（0336 G2）：standard 维度派生 UHD/HD/SD/Other */
    tier?: string;
  }>;
}

export interface ThankItem {
  username: string | null;
  created_at: string;
}

/** 同组版本（0069 聚合组：同一资源的多个年份/版本/清晰度） */
export function GroupVersions({
  group,
  dict,
}: {
  group: GroupInfo;
  dict: GroupDict;
}) {
  return (
    <Fold
      title={`${dict.groupTitle}：${group.group?.name}`}
      count={group.items.length}
    >
      {/* 组订阅（0075）：新版本过审时通知 */}
      <div className="mb-2 flex justify-end">
        <GroupSubscribeButton
          groupId={group.group!.id}
          initialSubscribed={group.subscribed ?? false}
        />
      </div>
      <div className="brand-wide-table-scroll">
      <table className="td-files">
        <tbody>
          {group.items.map((g) => (
            <tr key={g.id} className={g.current ? "font-bold" : undefined}>
              <td className="min-w-0 truncate">
                {g.current ? (
                  <span title={g.name}>{g.name}</span>
                ) : (
                  <a href={`/torrent/${g.id}`} className="hover:underline">
                    {g.name}
                  </a>
                )}
                {g.official && (
                  <Badge tone="brand" variant="solid">
                    {dict.official}
                  </Badge>
                )}
                {tierBadge(g.tier)}
              </td>
              <td className="num shrink-0 text-right text-sub">
                {g.current ? (
                  dict.current
                ) : (
                  <>
                    <span className="text-success">{g.seeders}</span> ·{" "}
                    {formatBytes(g.size)}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </Fold>
  );
}

/** 多版本分槽徽标（0336 G2，PTP 口径）：UHD/HD/SD 三档可见，Other 不显示。
 *  tier 由后端按 standard 维度派生下发，前端不自行推断。 */
function tierBadge(tier?: string) {
  if (!tier || tier === "Other") return null;
  // 画质档是内容语义（PTP 口径三色），不随主题换肤（W-36 content-* 令牌）
  const background =
    tier === "UHD"
      ? "var(--content-tier-uhd)"
      : tier === "HD"
        ? "var(--content-tier-hd)"
        : "var(--content-tier-sd)";
  return (
    <span className="sticker ml-1" data-variant="tier" style={{ background }}>
      {tier}
    </span>
  );
}

/** 感谢者（同类站口径：头像占位 + 用户名） */
export function Thankers({
  thanks,
  count,
  dict,
  locale,
  footer,
}: {
  thanks: ThankItem[];
  count: number;
  dict: DetailBlocksDict;
  locale: Locale;
  /** InfoHash 尾行挂折叠卡底部（.td-infohash）；无感谢者时由调用侧独立成段 */
  footer?: React.ReactNode;
}) {
  return (
    <Fold title={dict.thankersTitle} count={count}>
      <p className="flex flex-wrap gap-2">
        {thanks.map((th, i) => (
          <span
            key={i}
            className="td-thanker"
            title={new Date(th.created_at).toLocaleString(dateLocale(locale))}
          >
            <span className="td-thanker__avatar" aria-hidden>
              {(th.username ?? "?").slice(0, 1).toUpperCase()}
            </span>
            {th.username ?? dict.anonymous}
          </span>
        ))}
      </p>
      {footer}
    </Fold>
  );
}

/** 评论区（staff 删评按钮常显，无权限由后端 403 兜底；0156 嵌套回复：
 *  回复挂根楼层、组内缩进平铺 + 「回复 @xxx」标注。聚合审计 P2-3：
 *  首屏只带 20 条，计数用调用侧传入的真实总数（torrent.comments），
 *  更早楼层由 CommentsLoadMore 分页拉取。 */
export function Comments({
  comments: initial,
  torrentId,
  dict,
  locale,
  embedded,
  total,
}: {
  comments: TorrentComment[];
  torrentId: number;
  dict: DetailBlocksDict;
  locale: Locale;
  /** M5.8 移动端折叠内嵌：去掉 section/h2 外壳（标题由折叠条承担） */
  embedded?: boolean;
  /** 评论总数（torrent.comments 口径）；缺省回落 initial.length */
  total?: number;
}) {
  const [comments, setComments] = useState(initial);
  const totalCount = total ?? comments.length;
  const inner = (
    <>
      {comments.map((c) => (
        <div
          key={c.id}
          className={`td-comment ${c.parent_id ? "td-comment--reply" : ""}`}
        >
          <div className="td-comment__side">
            <span className="td-comment__avatar" aria-hidden>
              {(c.username ?? "?").slice(0, 1).toUpperCase()}
            </span>
            <p className="text-sm font-bold">
              {c.username ?? dict.anonymous}
            </p>
            <p
              className="mt-1 text-xs text-sub"
              title={new Date(c.created_at).toLocaleString(dateLocale(locale))}
            >
              {relTime(c.created_at, dict)}
            </p>
            {/* staff 删评：按钮常显，无权限由后端 403 兜底 */}
            <CommentDeleteButton torrentId={torrentId} commentId={c.id} />
          </div>
          <p className="td-comment__body">
            {c.reply_to_user && (
              <span className="td-comment__replyto">
                {dict.replyTo.replace("{user}", c.reply_to_user)}
              </span>
            )}
            {c.body}
          </p>
          <div className="td-comment__ops">
            {/* 传被回复评论本身：后端会归一到根楼层，并用它写
                reply_to_user。传根楼层会丢掉「回复 @某条回复」的标注。 */}
            <CommentReplyButton
              target={{
                torrentId,
                targetId: c.id,
                targetUser: c.username ?? "",
              }}
            />
            <CommentLikeButton
              torrentId={torrentId}
              commentId={c.id}
              initialLikes={c.likes ?? 0}
              initialLiked={Boolean(c.liked_by_me)}
            />
          </div>
        </div>
      ))}
      {comments.length === 0 && (
        /* 2026-10-03：此前是裸文字居中（无容器无引导），
           用户想评论不知道从哪下手。改用统一空态三件套。 */
        <EmptyState
          icon="topic"
          title={dict.noComments}
          compact
        />
      )}
      {/* 余量>0 出按钮；全部载入后（total>20）出「已显示全部」尾巴 */}
      {(totalCount > comments.length || totalCount > 20) && (
        <CommentsLoadMore
          comments={comments}
          setComments={setComments}
          torrentId={torrentId}
          total={totalCount}
          dict={dict}
        />
      )}
    </>
  );
  if (embedded) return inner;
  return (
    <section className="td-comments nexus-detail">
      <h2 className="td-sec-title">
        {dict.commentsTitle.replace("{n}", String(totalCount))}
      </h2>
      {inner}
    </section>
  );
}
