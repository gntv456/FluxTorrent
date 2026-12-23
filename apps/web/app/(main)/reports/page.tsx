import { redirect } from "next/navigation";
import { api } from "@/lib/api-client";
import { isStaffClass } from "@/lib/domain/user-class";
import { legacyReportsHref } from "@/lib/mail-redirect";

export const dynamic = "force-dynamic";

/**
 * 旧 /reports → 按去向转发（IA v2.6，2026-12-23）。
 *
 * 这一页曾把两件性质相反的事塞在一起：全员可提交的裸表单 + 仅管理组的
 * 处理队列。现在提交收进信箱（与新建工单同构，深链预填对象、不再手填
 * 数字 ID），处理队列并入作弊者工作台 /cheaterbox（与事件 / 案件同类）。
 *
 * 带 type/id 的深链（种子页「举报」）不分身份，一律进信箱举报弹窗；
 * 裸 /reports 按身份落：员工 → 工作台，会员 → 空表单。身份取不到按会员。
 */
export default async function ReportsRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [sp, me] = await Promise.all([
    searchParams,
    api.get<{ class_id?: number }>("/api/v1/me").catch(() => null),
  ]);
  const isStaff = me ? isStaffClass(me.class_id) : false;
  redirect(legacyReportsHref(sp, isStaff));
}
