"use client";

import { useRef } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { Icon } from "@/components/icons";
import { useScrollEdge } from "@/lib/hooks/use-scroll-edge";

/** 首页手机端快捷入口宫格（4×2）。
 *
 *  底栏只有 5 个 tab，其余入口全靠 59 项的抽屉——手机上要找「字幕」「邀请」
 *  得先开抽屉再翻。新版把 7 个高频入口平铺到首屏，聊天室占第一格（活体入口：
 *  红点 + 珊瑚色，区别于普通页面入口，点击开底部抽屉而不是跳页）。 */

interface QuickItem {
  key: string;
  label: string;
  icon: string;
  href: string;
  /** 配色档：sky / sun / mint */
  tone: "" | "is-alt" | "is-alt2";
}

export function MobileQuickGrid({
  onChat,
  mods = {},
}: {
  onChat: () => void;
  /** 模块开关（2026-12-22 IA 优化）：桌面导航与抽屉按 module 闸过滤，这里
   *  此前恒排 8 项——关闭的模块仍露入口，点进去是模块关闭空态 */
  mods?: Record<string, boolean>;
}) {
  const { dict } = useI18n();
  const t = dict.mhome;
  const mod = (k: string) => mods[k] !== false;
  // 被裁入口露得太少时看不出还能滑（实测第 7 个只露 7px）——打边缘标记配渐隐
  const ref = useRef<HTMLElement>(null);
  const edge = useScrollEdge(ref);
  const all: (QuickItem & { mod?: string })[] = [
    { key: "chat", label: t.quickChat, icon: "messages",
      href: "", tone: "", mod: "shoutbox" },
    { key: "forums", label: t.quickForums, icon: "forums",
      href: "/forums", tone: "is-alt", mod: "forums" },
    { key: "subs", label: t.quickSubs, icon: "subtitle",
      href: "/subtitles", tone: "is-alt2", mod: "subtitles" },
    { key: "top", label: t.quickTop, icon: "ranking",
      href: "/top", tone: "" },
    { key: "bank", label: t.quickBank, icon: "bank",
      href: "/bank", tone: "is-alt", mod: "bank" },
    { key: "req", label: t.quickReq, icon: "request",
      href: "/requests", tone: "is-alt2", mod: "requests" },
    { key: "invite", label: t.quickInvite, icon: "invite",
      href: "/invites", tone: "", mod: "invites" },
    { key: "games", label: t.quickGames, icon: "game",
      href: "/games", tone: "is-alt", mod: "games" },
  ];
  const items = all.filter((it) => !it.mod || mod(it.mod));
  return (
    <nav
      ref={ref}
      className="mhome-quick md:hidden"
      aria-label={t.quickTitle}
      data-scroll-edge={edge || undefined}
    >
      {items.map((it) =>
        it.key === "chat" ? (
          <button
            type="button"
            key={it.key}
            className="mhome-quick__item is-live"
            onClick={onChat}
          >
            <span className="mhome-quick__icon">
              <Icon name={it.icon} size={19} />
              <i className="mhome-quick__dot" aria-hidden="true" />
            </span>
            <span>{it.label}</span>
          </button>
        ) : (
          <Link
            key={it.key}
            href={it.href}
            prefetch={false}
            className={"mhome-quick__item " + it.tone}
          >
            <span className="mhome-quick__icon">
              <Icon name={it.icon} size={19} />
            </span>
            <span>{it.label}</span>
          </Link>
        ),
      )}
    </nav>
  );
}
