"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";

import { useI18n } from "@/i18n/client";
import { dateLocale } from "@/i18n/config";
import type {
  PmThread,
  PmThreadMsg,
} from "@/components/staff-box-shared";
import { PmThreadMsgs } from "@/components/staff-box-pm-thread";

/** 管理组私信视图（从 components/staff-box.tsx 按域拆出）。
 *
 *  IA v2.4（2026-12-23 站长反馈「查看了信件也没什么变化，有没有回复也不
 *  知道」）：此前是单条消息平铺——root 自己群发的广播（主站「发布权限下调」
 *  38 人）和真人来信混排，已读没读、回没回都看不出来。现在：
 *  - 按**会话**聚合，一行一位成员；
 *  - 「待回复」= 对方最后发言晚于我，单独一区排最前；
 *  - 未读圆点 + 加粗；展开才看往来；我发出的群发折叠在最下。
 *
 *  ⚠ 浅底/标签色一律走 var(--…) 令牌：语义色类（bg-sun-soft 等）会被
 *  design 门禁按 palette 直写拦下。 */

const ROW_CLS =
  "flex w-full items-center gap-3 px-4 py-3 text-left min-h-11";

/** 会话行容器：自建边框（不用 .brand-panel——它自带 1px border，会把
 *  未读色条的 border-l-4 按样式表顺序盖掉；本地实测色条宽度=1px）。 */
const ROW_BOX =
  "overflow-hidden rounded-[var(--r-md)] border bg-[var(--compat-paper)] " +
  "shadow-[var(--shadow-card)]";
/** 未读：左侧 4px 色条（与站内信卡片同一枚令牌） */
const UNREAD_BAR = "border-l-4 border-l-[var(--compat-orange)]";
const READ_BOX = "border-[var(--compat-line)]";
/** 展开区：与会话行头部用虚线分隔 */
const OPEN_BOX_CLS =
  "border-t border-dashed border-[var(--border-soft)] px-4 py-3";
const SECTION_TITLE = "mb-2 text-sm font-bold text-[var(--tone-warn)]";

/** 「谁说的：主题 — 摘要」 */
function snippetOf(
  t: PmThread,
  mePrefix: string,
): string {
  const body = t.last_body.replace(/\s+/g, " ").slice(0, 60);
  const who = t.last_from_me ? mePrefix : `${t.other_name ?? "Staff"}: `;
  return `${who}${t.last_subject}${body ? ` — ${body}` : ""}`;
}

export function PmList({
  rows,
  openId,
  msgs,
  onToggleOpen,
  onReply,
  emptyLabel,
}: {
  rows: PmThread[];
  /** 展开中的会话（对方 uid） */
  openId: number | null;
  /** 展开会话的消息（null = 还在拉） */
  msgs: PmThreadMsg[] | null;
  onToggleOpen: (otherId: number) => void;
  onReply: (otherId: number, otherName: string | null, m: PmThreadMsg) => void;
  emptyLabel: string;
}) {
  const { dict, locale } = useI18n();
  const s = dict.staffbox;
  const [showMine, setShowMine] = useState(false);
  const needs = rows.filter((t) => t.needs_reply);
  const mine = rows.filter((t) => t.i_started);
  const rest = rows.filter((t) => !t.needs_reply && !t.i_started);

  const Row = ({ t }: { t: PmThread }) => {
    const unread = t.unread > 0;
    const open = openId === t.other_id;
    return (
      <li
        className={`${ROW_BOX} ${unread ? UNREAD_BAR : READ_BOX}`}
        data-needs-reply={t.needs_reply ? "1" : "0"}
        data-unread={unread ? "1" : "0"}
        data-other={t.other_id}
      >
        <button
          type="button"
          aria-expanded={open}
          className={ROW_CLS}
          onClick={() => onToggleOpen(t.other_id)}
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b
                className={
                  unread ? "text-[var(--compat-orange-dark)]" : "text-ink"
                }
              >
                {t.other_name ?? "Staff"}
              </b>
              {t.needs_reply && (
                <Badge tone="warn" data-pm-pill="needs">
                  {s.pmNeedsReply}
                </Badge>
              )}
              {unread && (
                <Badge tone="brand" data-pm-pill="unread">
                  {s.pmUnread.replace("{n}", String(t.unread))}
                </Badge>
              )}
              <span className="text-xs text-[var(--text-faint)]">
                {s.pmCount.replace("{n}", String(t.n))}
              </span>
            </span>
            <span
              className={`mt-0.5 block truncate text-sm ${
                unread ? "font-bold" : "text-[var(--text-faint)]"
              }`}
            >
              {snippetOf(t, s.pmMePrefix)}
            </span>
          </span>
          <time className="shrink-0 text-xs text-[var(--text-faint)]">
            {new Date(t.last_at).toLocaleString(dateLocale(locale), {
              month: "numeric",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </button>
        {open && (
          <div
            className={OPEN_BOX_CLS}
            data-pm-open={t.other_id}
          >
            <PmThreadMsgs
              msgs={msgs}
              otherId={t.other_id}
              otherName={t.other_name}
              onReply={onReply}
            />
          </div>
        )}
      </li>
    );
  };

  if (rows.length === 0) {
    return <p className="text-sm text-sub">{emptyLabel}</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {needs.length > 0 && (
        <section data-pm-section="needs">
          <h3 className={SECTION_TITLE}>
            {s.pmNeedsSection.replace("{n}", String(needs.length))}
          </h3>
          <ul className="flex flex-col gap-2">
            {needs.map((t) => (
              <Row key={t.other_id} t={t} />
            ))}
          </ul>
        </section>
      )}
      {rest.length > 0 && (
        <section data-pm-section="rest">
          {needs.length > 0 && (
            <h3 className="mb-2 text-sm font-bold text-sub">
              {s.pmRestSection}
            </h3>
          )}
          <ul className="flex flex-col gap-2">
            {rest.map((t) => (
              <Row key={t.other_id} t={t} />
            ))}
          </ul>
        </section>
      )}
      {mine.length > 0 && (
        <section data-pm-section="mine">
          <button
            type="button"
            aria-expanded={showMine}
            onClick={() => setShowMine((v) => !v)}
            className="mb-2 text-sm font-bold text-sub"
          >
            {showMine ? "▾" : "▸"}{" "}
            {s.pmMineSection.replace("{n}", String(mine.length))}
          </button>
          {showMine && (
            <ul className="flex flex-col gap-2">
              {mine.map((t) => (
                <Row key={t.other_id} t={t} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
