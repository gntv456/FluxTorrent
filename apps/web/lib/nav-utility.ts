/** ⌘K 常用页面（2026-12-22 IA 优化）。
 *
 *  主导航树只放任务入口；通知中心 / 个人中心 / 会员列表 / 站规 / 举报 /
 *  管理组联系 / RSS / API 文档等工具页不进顶栏，但搜索必须能直达。
 *  文案全部取自当前字典（四语随语言走），本件零字面量。 */

import type { Dict } from "@/i18n/zh-CN";
import type { ModuleGate } from "./nav-menu";
import type { PaletteItem } from "@/components/command-palette-core";
import { reportComposeHref } from "./mail-redirect";
import { USERCP_NAV } from "./usercp-nav";

export type UtilityNavItem = PaletteItem;

export function utilityNavItems(
  dict: Dict,
  mod: ModuleGate = () => true,
): UtilityNavItem[] {
  const mail = dict.mail;
  const account = dict.my.center;
  return [
    { href: "/help", label: dict.help.title },
    ...(mod("messages") ? [
      { href: "/mail?v=pm", label: mail.pm, hint: mail.title },
      { href: "/mail?v=notices", label: mail.notices, hint: mail.title },
      { href: "/mail?v=sent", label: mail.sent, hint: mail.title },
      { href: "/mail?v=tickets", label: mail.myTickets, hint: mail.title },
      { href: "/mail?v=replies", label: mail.staffReplies, hint: mail.title },
      { href: reportComposeHref(null, null), label: dict.reportbox.title,
        hint: mail.title },
    ] : []),
    { href: "/my", label: account },
    { href: "/my/torrentlist", label: dict.mytl.title, hint: account },
    { href: "/me/subscriptions?tab=bookmarks",
      label: dict.subscriptions.tabBookmarks, hint: dict.nav.subsCenter },
    ...USERCP_NAV.filter(({ key }) =>
      key !== "overview" && (key !== "wishlist" || mod("wishlist")) &&
      (key !== "forum" || mod("forums")),
    ).map(({ key }) => ({
      href: `/my?tab=${key}`, label: dict.usercp.tabs[key],
      hint: account, searchOnly: true,
    })),
    { href: "/users", label: dict.users.title },
    { href: "/collections", label: dict.collections.title },
    ...(mod("dressup")
      ? [{ href: "/dressup", label: dict.dressup.title }]
      : []),
    { href: "/rules", label: dict.rules.title },
    { href: "/about", label: dict.about.title },
    { href: "/api-docs", label: dict.apidocs.title },
    { href: "/getrss", label: dict.getrss.title },
  ];
}
