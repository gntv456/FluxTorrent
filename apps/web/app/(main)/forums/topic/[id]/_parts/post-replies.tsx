/**
 * 楼中楼（0163）渲染，2026-12-03 从 post-row.tsx 拆出（行数门禁 300）：
 * 挂在所属顶层楼下的回复，缩进浅底展示。PostRow 同文件老常量随迁。
 */
import Link from "next/link";
import { MarkdownRenderer } from "@/components/forum-markdown";
import { hasBBCode, renderBBCode } from "@/lib/bbcode";
import type { Post } from "@fluxtorrent/domain-types";
import type { Dict } from "@/i18n/zh-CN";
import { dateLocale } from "@/i18n/config";
import type { Locale } from "@/i18n/config";

const REPLIES_BOX =
  "mt-2 flex flex-col gap-2 rounded-[var(--r-md)] " +
  "bg-[var(--surface-sunken)] p-3";
const MINI_AVATAR =
  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center " +
  "rounded-[var(--r-sm)] border border-line bg-[var(--surface-card)]";

/** 楼中楼正文双路渲染（与楼层同口径：BBCode 优先） */
function ReplyBody({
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

export function PostReplies({
  replies,
  dict,
  locale,
  embedRules,
}: {
  replies: Post[] | null;
  dict: Dict;
  locale: Locale;
  embedRules: import("@/lib/data-forum").EmbedRule[] | null;
}) {
  if (!replies || replies.length === 0) return null;
  return (
    <div className={REPLIES_BOX}>
      {replies.map((r) => (
        <div key={r.id} id={`p${r.id}`} className="flex items-start gap-2">
          <span className={MINI_AVATAR}>
            {r.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={r.avatar_url}
                alt={r.username ?? ""}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-xs font-bold text-deep">
                {(r.username ?? "?").slice(0, 1)}
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-5">
              {r.user_id ? (
                <Link
                  href={`/users/${r.user_id}`}
                  className="font-bold text-[var(--tone-brand)] hover:underline"
                >
                  {r.username}
                </Link>
              ) : (
                <b>{r.username ?? dict.torrent.anonymous}</b>
              )}
              {r.reply_to_name && (
                <span className="text-sub"> 回复 @{r.reply_to_name}</span>
              )}
            </p>
            <ReplyBody body={r.body} embedRules={embedRules} />
            <p className="text-xs text-fainter">
              {new Date(r.created_at).toLocaleString(dateLocale(locale))}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
