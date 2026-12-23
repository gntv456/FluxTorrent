import { redirect } from "next/navigation";
import { legacyMailHref } from "@/lib/mail-redirect";

export const dynamic = "force-dynamic";

/** 旧「PM 管理组」→ 信箱·我的工单（2026-12-23 重设计）。
 *  会员点「我的工单」直接看工单列表，追问在阅读窗格里。 */
export default async function ContactStaffRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacyMailHref("/contactstaff", await searchParams));
}
