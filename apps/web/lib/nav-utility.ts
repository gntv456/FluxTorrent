/** ⌘K 常用页面（2026-12-22 IA 优化）。
 *
 *  主导航树只放任务入口；通知中心 / 个人中心 / 会员列表 / 站规 / 举报 /
 *  管理组联系 / RSS / API 文档等工具页不进顶栏，但搜索必须能直达。
 *  文案全部取自当前字典（四语随语言走），本件零字面量。 */

import type { Dict } from "@/i18n/zh-CN";
import { reportComposeHref } from "./mail-redirect";

export type UtilityNavItem = { href: string; label: string };

export function utilityNavItems(dict: Dict): UtilityNavItem[] {
  return [
    { href: "/help", label: dict.help.title },
    { href: "/mail?v=notices", label: dict.mail.title },
    { href: "/my", label: dict.my.center },
    { href: "/users", label: dict.users.title },
    { href: "/collections", label: dict.collections.title },
    { href: "/dressup", label: dict.dressup.title },
    { href: "/rules", label: dict.rules.title },
    { href: "/about", label: dict.about.title },
    { href: "/api-docs", label: dict.apidocs.title },
    // 举报的提交在信箱（IA v2.6）；处理队列在 /cheaterbox 工作台
    { href: reportComposeHref(null, null), label: dict.reportbox.title },
    { href: "/mail?v=tickets", label: dict.mail.myTickets },
    { href: "/getrss", label: dict.getrss.title },
  ];
}
