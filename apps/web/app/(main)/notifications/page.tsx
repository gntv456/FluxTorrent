import { redirect } from "next/navigation";
import { legacyMailHref } from "@/lib/mail-redirect";

export const dynamic = "force-dynamic";

/** 旧「通知中心」→ 信箱·通知（2026-12-23 重设计）。
 *  原页的三张聚合卡（未读私信 / 管理组来信 / H&R）与全站动态不再单列：
 *  信箱侧栏角标承载前两张，H&R 入口在侧栏菜单，动态流在首页。 */
export default async function NotificationsRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacyMailHref("/notifications", await searchParams));
}
