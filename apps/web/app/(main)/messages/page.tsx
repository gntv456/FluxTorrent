import { redirect } from "next/navigation";
import { legacyMailHref } from "@/lib/mail-redirect";

export const dynamic = "force-dynamic";

/** 旧「站内消息中心」→ 信箱（2026-12-23 重设计收编四页为一）。
 *  用页面级 redirect 而非 next.config：查询串方言（?box=sent 等）要映射。
 *  模块关闭的守卫由 /mail 自己承担，这里不再判。 */
export default async function MessagesRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacyMailHref("/messages", await searchParams));
}
