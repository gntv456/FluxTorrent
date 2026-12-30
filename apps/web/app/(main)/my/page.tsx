import "@/app/styles/pt-tasks.css";
import Link from "next/link";
import { UsercpPanel, type Overview } from "@/components/usercp";
import { USERCP_NAV } from "@/lib/usercp-nav";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { getDict } from "@/i18n/server";
import { accountHealthCopy } from "@/i18n/account-health";
import { getSiteProfile } from "@/lib/site-profile";
import { api } from "@/lib/api-client";

export const dynamic = "force-dynamic";

/** 控制面板 —— 像素级复刻 NexusPHP usercp：侧边六项导航 + 账户概览/四组设定 */
export default async function MyPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { dict, locale } = await getDict();
  const profile = await getSiteProfile().catch(() => null);
  // 页面头所需的身份信息（样图 § pg-head：面包屑 + 标题 + 描述 + 右侧徽章）。
  // 取不到就降级为无描述，绝不因此挡住控制面板本身。
  const ov = await api.get<Overview>("/api/v1/me/overview").catch(() => null);
  const nav = USERCP_NAV.filter(({ key }) =>
    (key !== "wishlist" || profile?.modules?.wishlist !== false) &&
    (key !== "forum" || profile?.modules?.forums !== false),
  );
  const sp = await searchParams;
  const tab = nav.find(n => n.key === sp.tab)?.key ?? "overview";
  // 站龄（整年）：描述行「用户名 · 等级 · N 年站龄」（样图措辞）
  const years = ov?.created_at
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(ov.created_at).getTime()) / 31557600000,
        ),
      )
    : null;
  const sub = ov
    ? [
        ov.username,
        ov.class_name ?? null,
        years === null ? null : `${years} ${dict.my.yearsSuffix}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        eyebrow={`${dict.my.homeCrumb} / ${dict.my.center}`}
        title={dict.my.center}
        sub={sub}
        aside={
          ov?.email ? (
            <Badge tone="brand">{dict.my.emailBound}</Badge>
          ) : undefined
        }
      />
      <UsercpPanel initialTab={tab} nav={nav} />
      <p className="flex flex-wrap gap-x-3 text-xs text-sub">
        {tab !== "overview" &&
        <Link href="/account-health" className="faqlink tapx">
          {accountHealthCopy[locale].title}
        </Link>}
        <Link href="/faq" className="faqlink tapx">
          {dict.faq.title}
        </Link>
      </p>
    </div>
  );
}
