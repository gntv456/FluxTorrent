import { getDict } from "@/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { InviteManager } from "@/components/invite-manager";
import "@/app/styles/ux-product.css";
import { requireModule } from "@/components/module-gate";
import { getSiteProfile } from "@/lib/site-profile";

export const dynamic = "force-dynamic";

/** 邀请管理（NP invite.php 口径）：配额概览 + 生成/兑换 + 邮件发送 + 状态列表 */
export default async function InvitesPage() {
  // U1 模块页守卫：invites 关闭时渲染统一空态（四审 L5 P1 补挂键）
  const gate = await requireModule("invites");
  if (gate) return gate;

  const { dict } = await getDict();
  const profile = await getSiteProfile();
  return (
    <div className="flex flex-col gap-4">
      {/* 2026-10-17 对齐样图集 § tplInvite：原先这里是裸 h1 + span，改成
          全站统一的 PageHeader（白卡外壳 + 眉标 + 副标题）。
          2026-12-22 IA 优化：眉标改走字典面包屑（此前硬编码西文短词，
          全站其余页头已是本地化「首页 / 我的 / …」路径） */}
      <PageHeader
        eyebrow={`${dict.my.title} / ${dict.invites.title}`}
        title={dict.invites.title}
        sub={dict.invites.subtitle}
        aside={<span className="sticker">{profile.brand}</span>}
      />
      <InviteManager />
    </div>
  );
}
