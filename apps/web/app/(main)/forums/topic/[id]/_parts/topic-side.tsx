"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n, apiErrorMessage } from "@/i18n/client";
import { toast } from "@/components/ui/toast";
import type { Dict } from "@/i18n/zh-CN";

/** 帖子页右栏：赞/藏/回 三键 + 本文目录（2026-11-12 三栏改版）。
 *
 *  滚动到任意深度都能一键赞藏回，不用回顶部。三个动作：
 *  - 点赞：乐观更新调 /forums/posts/{首楼}/like（PostVoteBar 同口径），
 *    首楼 id 由服务端传入；
 *  - 收藏：乐观更新调 /forums/topics/{id}/favorite（TopicFavoriteButton
 *    同口径）。2026-12-09 修复：此前是锚点链接，favHref 被传成回复锚点
 *    （#tp-reply-anchor）——点「收藏」滚到的是回复框，收藏没发生。
 *  - 回复：锚点跳到底部回复框。
 *  本文目录：从正文 Markdown 标题（h2/h3）抽取（服务端传给 id 列表），
 *  点击平滑滚动 + 高亮当前节（IntersectionObserver，锚点条同款口径）。
 *  无标题的长帖目录块不渲染，不演空态。 */

export interface TocItem {
  id: string;
  text: string;
  level: number;
}

export function TopicSideActions({
  firstPostId,
  topicId,
  likes,
  liked,
  faved,
  favorites,
  canLike,
  replyHref,
  toc,
  labels,
}: {
  firstPostId: number;
  topicId: number;
  likes: number;
  liked: boolean;
  faved: boolean;
  favorites: number;
  /** 未登录/无权限时点赞钮禁用（头部操作行同门） */
  canLike: boolean;
  /** 回复锚点（页内 #id） */
  replyHref: string;
  toc: TocItem[];
  labels: Pick<
    Dict["forums3"],
    "sideLike" | "sideFav" | "sideReply" | "tocTitle" | "sideNoToc"
  >;
}) {
  return (
    <>
      <SideActions
        firstPostId={firstPostId}
        topicId={topicId}
        likes={likes}
        liked={liked}
        faved={faved}
        favorites={favorites}
        canLike={canLike}
        replyHref={replyHref}
        labels={labels}
      />
      {toc.length > 0 ? (
        <TopicToc items={toc} title={labels.tocTitle} />
      ) : null}
    </>
  );
}

function SideActions({
  firstPostId,
  topicId,
  likes,
  liked,
  faved,
  favorites,
  canLike,
  replyHref,
  labels,
}: {
  firstPostId: number;
  topicId: number;
  likes: number;
  liked: boolean;
  faved: boolean;
  favorites: number;
  canLike: boolean;
  replyHref: string;
  labels: Pick<Dict["forums3"], "sideLike" | "sideFav" | "sideReply">;
}) {
  const { dict } = useI18n();
  const [on, setOn] = useState(liked);
  const [n, setN] = useState(likes);
  const [fav, setFav] = useState(faved);
  const [fn, setFn] = useState(favorites);
  const [busy, setBusy] = useState(false);

  // 点赞 / 收藏共用一套乐观更新：先翻 UI，失败回滚并 toast（带 request_id 可报障）。
  async function optimistic(kind: "like" | "fav"): Promise<void> {
    const cur = kind === "like" ? on : fav;
    const next = !cur;
    const setter = kind === "like" ? setOn : setFav;
    const count = kind === "like" ? setN : setFn;
    setter(next);
    count((x) => x + (next ? 1 : -1));
    try {
      // `if (r)` 与 TopicFavoriteButton 同口径：request<T> 返回的是信封里的
      // data，后端 code=0 而 data 为空时这里就是 null——保留乐观值即可，
      // 别读空值的属性（会把一次成功的操作误报成失败）。
      if (kind === "like") {
        const r = next
          ? await api.post<{ likes: number; liked: boolean }>(
              `/api/v1/forums/posts/${firstPostId}/like`,
            )
          : await api.del<{ likes: number; liked: boolean }>(
              `/api/v1/forums/posts/${firstPostId}/like`,
            );
        if (r) {
          setOn(r.liked);
          setN(r.likes);
        }
      } else {
        const r = next
          ? await api.post<{ favorites: number; faved: boolean }>(
              `/api/v1/forums/topics/${topicId}/favorite`,
            )
          : await api.del<{ favorites: number; faved: boolean }>(
              `/api/v1/forums/topics/${topicId}/favorite`,
            );
        if (r) {
          setFav(r.faved);
          setFn(r.favorites);
        }
      }
    } catch (e) {
      setter(cur);
      count((x) => x + (next ? -1 : 1));
      // rid 先算、与 toast.error 同行：ui_review_guard 的 R4 逐行判定只认同行的
      // requestId（多行写法会被记成「裸 toast」），口径同 forum-post-pin.tsx。
      const rid = e instanceof ApiError ? e.requestId : undefined;
      toast.error(apiErrorMessage(dict, e), { requestId: rid });
    }
  }

  async function toggle() {
    if (busy || !canLike) return;
    setBusy(true);
    await optimistic("like");
    setBusy(false);
  }

  async function toggleFav() {
    if (busy) return;
    setBusy(true);
    await optimistic("fav");
    setBusy(false);
  }

  return (
    <section className="side-card" aria-label={labels.sideLike}>
      <div className="tp-side__acts">
        <button
          type="button"
          onClick={toggle}
          disabled={busy || !canLike}
          aria-pressed={on}
          className={`tp-side__act tp-side__act--like${on ? " is-on" : ""}`}
        >
          <span aria-hidden>👍</span>
          <b className="num">{n}</b>
          <span>{labels.sideLike}</span>
        </button>
        <button
          type="button"
          onClick={toggleFav}
          disabled={busy}
          aria-pressed={fav}
          className={`tp-side__act${fav ? " is-on" : ""}`}
        >
          <span aria-hidden>{fav ? "⭐" : "☆"}</span>
          <b className="num">{fn > 0 ? fn : ""}</b>
          <span>{labels.sideFav}</span>
        </button>
        <a href={replyHref} className="tp-side__act">
          <span aria-hidden>💬</span>
          <span>{labels.sideReply}</span>
        </a>
      </div>
    </section>
  );
}

function TopicToc({ items, title }: { items: TocItem[]; title: string }) {
  const [on, setOn] = useState<string | null>(null);
  useEffect(() => {
    const els = items
      .map((it) => document.getElementById(it.id))
      .filter((e): e is HTMLElement => !!e);
    if (els.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const first = items.find((it) => {
            const el = document.getElementById(it.id);
            return el && els.includes(el) && e.target === el;
          });
          if (first && e.isIntersecting) setOn(first.id);
        }
      },
      { rootMargin: "-100px 0px -55% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  return (
    <nav className="side-card tp-toc" aria-label={title}>
      <h2 className="side-card__title">{title}</h2>
      <ul className="tp-toc__list">
        {items.map((it) => (
          <li key={it.id} className={it.level >= 3 ? "tp-toc__sub" : undefined}>
            <a
              href={`#${it.id}`}
              className={`tp-toc__a${on === it.id ? " is-on" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                const el = document.getElementById(it.id);
                if (!el) return;
                el.scrollIntoView({ behavior: "smooth", block: "start" });
                setOn(it.id);
              }}
            >
              {it.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
