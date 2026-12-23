import "@/app/styles/pages/mail.css";
import { api } from "@/lib/api-client";
import { MailShell } from "@/components/mail/mail-shell";
import { isStaffClass } from "@/lib/domain/user-class";
import { getDict } from "@/i18n/server";
import { requireModule } from "@/components/module-gate";

export const dynamic = "force-dynamic";

/**
 * 信箱（2026-12-23 重设计）：一个路由收编原 /messages（私信+通知）、
 * /staffbox（管理组）、/contactstaff（工单）、/notifications（聚合卡）四页。
 * 三栏分栏视图：侧栏 / 列表 / 阅读窗格；URL `?v=` 选视图、`?id=` 选中行。
 *
 * 身份在服务端算好传下去（/me 的 class_id）：首帧就要知道是不是员工，
 * 否则会员带 ?v=inbox 进来会先对 /staffmessages 发一口 403 再回落
 * （2026-12-23 浏览器走查抓到）。/me 取不到时传 null，客户端按 badges 推。
 */
export default async function MailPage() {
  // U1 模块页守卫：关闭时渲染统一空态
  const gate = await requireModule("messages");
  if (gate) return gate;
  const [me] = await Promise.all([
    api.get<{ class_id?: number }>("/api/v1/me").catch(() => null),
    getDict(),
  ]);
  const isStaff = me ? isStaffClass(me.class_id) : null;
  return <MailShell isStaff={isStaff} />;
}
