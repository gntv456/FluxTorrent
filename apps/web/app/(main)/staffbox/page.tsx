import { redirect } from "next/navigation";
import { legacyMailHref } from "@/lib/mail-redirect";

export const dynamic = "force-dynamic";

/** 旧「管理组信箱」→ 信箱·用户来信 / 系统告警（2026-12-23 重设计）。
 *  旧页对会员有一次 redirect("/contactstaff")：新页按身份渲染侧栏，
 *  会员看不到员工队列，那次跳转不再需要。 */
export default async function StaffBoxRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacyMailHref("/staffbox", await searchParams));
}
