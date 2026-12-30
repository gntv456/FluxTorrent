"use client";

/**
 * 信箱侧栏（2026-12-23 重设计）：顶级三项 + 自建文件夹 + 「管理组」分组。
 *
 * 「谁看到什么」只有一处规则（types.ts 的 visibleViews）；这里只渲染。
 * 徽标口径：私信和通知各自显示未读数；我的工单 = 待确认数；
 * 员工两项 = 未答队列 / 未处理告警。数字为 0 不挂徽标（HIG：侧栏
 * 徽标只在需要动手时出现）。窄屏同一份数据渲染成顶部横向胶囊。
 */

import { useEffect, useRef } from "react";
import { Icon } from "@/components/icons";
import { useI18n } from "@/i18n/client";
import type { Badges, MailView, PmBox } from "./types";
import { isPmView, visibleViews } from "./types";

const NAV_ICON: Record<MailView, string> = {
  pm: "mail",
  notices: "bell",
  sent: "external",
  tickets: "help",
  replies: "messages",
  inbox: "users",
  alerts: "warning",
};

/** 每个视图该显示的角标数（0 = 不显示） */
export function navCount(v: MailView, badges: Badges | null): number {
  if (!badges) return 0;
  if (v === "pm") {
    return Math.max(0, (badges.unread ?? 0) - (badges.notices_unread ?? 0));
  }
  if (v === "notices") return badges.notices_unread ?? 0;
  if (v === "tickets") return badges.tickets ?? 0;
  if (v === "inbox") return badges.staff?.staffbox ?? 0;
  if (v === "alerts") return badges.staff?.alerts ?? 0;
  return 0;
}

export function MailSidebar({
  view,
  isStaff,
  badges,
  boxes,
  boxId,
  onSelectView,
  onSelectBox,
}: {
  view: MailView;
  isStaff: boolean;
  badges: Badges | null;
  boxes: PmBox[];
  boxId: number | null;
  onSelectView: (v: MailView) => void;
  onSelectBox: (id: number | null) => void;
}) {
  const { dict } = useI18n();
  const t = dict.mail;
  // 一级三项 / 「管理组」下的二级项：二级 = 非私信类（含会员可见的两项）
  const views = visibleViews(isStaff);
  const top = views.filter((v) => isPmView(v));
  const staffGroup = views.filter((v) => !isPmView(v));
  const folders = boxes ?? [];
  const active = useRef<HTMLButtonElement>(null);
  // 只移动侧栏自身。深链、角标或文件夹异步到达时，保持当前项在视野内。
  useEffect(() => {
    const el = active.current;
    const nav = el?.closest("nav");
    if (!nav || !el) return;
    const reveal = () => {
      if (nav.scrollWidth <= nav.clientWidth) return;
      const item = el.getBoundingClientRect();
      const bounds = nav.getBoundingClientRect();
      if (item.left < bounds.left || item.right > bounds.right) {
        nav.scrollLeft += item.left - bounds.left -
          (bounds.width - item.width) / 2;
      }
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [view, boxId, badges, boxes, isStaff]);
  return (
    <>
      {top.map((v) => (
        <NavBtn
          key={v}
          activeRef={active}
          view={v}
          current={view === v && (v !== "pm" || boxId === null)}
          label={viewLabel(t, v)}
          n={navCount(v, badges)}
          onClick={() => onSelectView(v)}
        />
      ))}
      {folders.length > 0 && (
        <>
          <p className="mail__side-title">{t.folders}</p>
          {folders.map((b) => (
            <NavBtn
              key={`b${b.id}`}
              activeRef={active}
              view="pm"
              current={view === "pm" && boxId === b.id}
              label={b.name}
              n={b.count}
              onClick={() => onSelectBox(b.id)}
            />
          ))}
        </>
      )}
      <p className="mail__side-title">{t.staffGroup}</p>
      {staffGroup.map((v) => (
        <NavBtn
          key={v}
          activeRef={active}
          view={v}
          current={view === v}
          label={viewLabel(t, v)}
          n={navCount(v, badges)}
          onClick={() => onSelectView(v)}
          sub
        />
      ))}
    </>
  );
}

/** 视图名 → 字典文案（行/空态/工具条标题共用） */
export function viewLabel(
  t: {
    pm: string;
    notices: string;
    sent: string;
    myTickets: string;
    staffReplies: string;
    inbox: string;
    alerts: string;
  },
  v: MailView,
): string {
  if (v === "pm") return t.pm;
  if (v === "notices") return t.notices;
  if (v === "sent") return t.sent;
  if (v === "tickets") return t.myTickets;
  if (v === "replies") return t.staffReplies;
  if (v === "inbox") return t.inbox;
  return t.alerts;
}

function NavBtn({
  activeRef,
  view,
  current,
  label,
  n,
  onClick,
  sub,
}: {
  activeRef: React.RefObject<HTMLButtonElement | null>;
  view: MailView;
  current: boolean;
  label: string;
  n: number;
  onClick: () => void;
  sub?: boolean;
}) {
  return (
    <button
      ref={current ? activeRef : undefined}
      type="button"
      className={`mail__nav${sub ? " mail__nav--sub" : ""}`}
      aria-current={current ? "page" : undefined}
      onClick={onClick}
    >
      <span className="mail__nav-icon">
        <Icon name={NAV_ICON[view]} size={18} />
      </span>
      <span className="mail__nav-label">{label}</span>
      {n > 0 && (
        <span className={`mail__nav-n${current ? "" : " mail__nav-n--hot"}`}>
          {n > 99 ? "99+" : n}
        </span>
      )}
    </button>
  );
}
