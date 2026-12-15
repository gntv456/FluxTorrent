import React from "react";

/** 帖子类型徽标（0115）：normal 不显示；bounty/poll/lottery 用语义色区分。
 *  颜色全部取主题 token（--coral/--mint/--info），明暗主题自动适配，不写死色值。 */
const TYPE_META: Record<string, { emoji: string; color: string }> = {
  bounty: { emoji: "💰", color: "var(--coral)" },
  poll: { emoji: "📊", color: "var(--mint)" },
  lottery: { emoji: "🎁", color: "var(--info)" },
};

export function TypeBadge({
  type,
  label,
  className = "",
}: {
  type?: string | null;
  label?: string;
  className?: string;
}) {
  if (!type || type === "normal") return null;
  const meta = TYPE_META[type];
  if (!meta) return null;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full border border-line bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs font-bold ${className}`}
      style={{ color: meta.color }}
      title={label ?? type}
    >
      <span aria-hidden="true">{meta.emoji}</span>
      {label ?? type}
    </span>
  );
}

// TagChipData 已收编 @fluxtorrent/domain-types；re-export 保持既有导入路径
export type { TagChipData } from "@fluxtorrent/domain-types";
import type { TagChipData as _TCD } from "@fluxtorrent/domain-types";
import { tagChipStyle } from "@/lib/tag-style";

export function TagChip({
  tag,
  className = "",
}: {
  tag: _TCD;
  className?: string;
}) {
  return (
    <span
      className={`inline-block font-bold leading-normal ${className}`}
      style={{
        // 字色跟着底色走（lib/tag-style）：站型包导入的标签不写配色，存进来
        // 就是「空底 + 白字」，这里原先直接信存库值 ⇒ 论坛标签看不见字
        ...tagChipStyle(tag),
        fontSize: tag.font_size || "11px",
        padding: tag.padding || "1px 6px",
        borderRadius: tag.border_radius || "9999px",
      }}
    >
      {tag.name}
    </span>
  );
}

/** 话题标记文字徽章（样图 badge--notice/pin/sun）：公告 / 置顶 / 精华。
 *  样式（底色/字色/圆角）在 forums-home.css 的 .fh-badge 系。
 *
 *  2026-10-19：星形/图钉图标已按用户要求下线（只用文字徽章），
 *  原 StarMark 组件一并删除——标记一律用本组件表达。
 *  0542（2026-12-03）：新增 solved——主题「已解决」绿徽章。
 *  0572（2026-12-14）：「已解决」改由 TopicPills 以胶囊形式跟在标题后面
 *  （用户：挤在 h1 里的徽章很难看），本组件的 solved 档保留给仍按旧序
 *  排列的调用方。 */
export function MarkBadge({
  kind,
  label,
}: {
  kind: "notice" | "pin" | "ess" | "solved";
  label: string;
}) {
  return <span className={`fh-badge fh-badge--${kind}`}>{label}</span>;
}

/** 标题后的标签胶囊（0572，2026-12-14）。
 *
 *  「帖子的属性」——已解决 / 投票 / 抽奖 / 悬赏 / 官窑 / 技术贴——跟在
 *  **主题标题后面**；「帖子的状态」（公告 / 置顶 / 精华）仍排在标题前面，
 *  用 MarkBadge。详情头与列表行共用本组件：顺序、配色、哪个类型出胶囊
 *  只在这一处定，两处不会各长各的。
 *
 *  文案由调用方从字典取（本组件不绑 i18n：首页话题流是 RSC、列表行是
 *  client 组件，两边拿字典的方式不同）。
 *
 *  - typeLabel：topic_type 的译名；缺省或该类型没有胶囊（normal）则不出。
 *  - solved / official / tech：三个版主可设的标记，true 才出。 */
export function TopicPills({
  topicType,
  typeLabel,
  solved,
  official,
  tech,
  labels,
}: {
  topicType?: string | null;
  typeLabel?: string;
  solved?: boolean;
  official?: boolean;
  tech?: boolean;
  labels: { solved: string; official: string; tech: string };
}) {
  const items: { kind: string; text: string }[] = [];
  const kind =
    topicType === "poll" || topicType === "lottery" || topicType === "bounty"
      ? topicType
      : null;
  if (kind && typeLabel) items.push({ kind, text: typeLabel });
  if (official) items.push({ kind: "official", text: labels.official });
  if (tech) items.push({ kind: "tech", text: labels.tech });
  if (solved) items.push({ kind: "solved", text: labels.solved });
  if (items.length === 0) return null;
  return (
    <>
      {items.map((it) => (
        <span key={it.kind} className={`fh-pill fh-pill--${it.kind}`}>
          {it.text}
        </span>
      ))}
    </>
  );
}
