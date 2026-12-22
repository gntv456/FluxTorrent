import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { api, ApiError } from "@/lib/api-client";
import { getDict } from "@/i18n/server";
import { PANEL_BRAND } from "@/lib/ui-classes";
import { PageHeader } from "@/components/ui/page-header";

/**
 * 自定义页面（0187 一审 R4.4）：站长在后台造的任意内容页。
 * body 为后端 ammonia 消毒后的 HTML（与公告同防线），此处直接注水渲染。
 * 导航挂接：后台 menu_items 把自定义菜单 url 填 /p/{slug}。
 */

interface CustomPage {
  slug: string;
  title: string;
  body: string;
  updated_at: string;
}

interface HelpDocRef {
  slug: string;
  group: string;
}

/** 帮助中心目录（0274，公开只读）：用于识别本页是否属于帮助文档。
 *  失败回落空数组——只是少一条「帮助中心」面包屑，不拖垮正文。 */
const loadHelpDocs = cache(async (): Promise<HelpDocRef[]> =>
  api.get<HelpDocRef[]>("/api/v1/help-docs").catch(() => []),
);

/** 一次请求内 metadata 与正文共用同一次取数（React cache 去重）。
 *  P-313：旧写法裸 `catch { return null }` 把 500/网络失败与「slug 真不存在」
 *  合成同一个 404——而 /p/{slug} 在 sitemap 里，接口抖一下就把真页面从爬虫
 *  索引里摘掉。只有确实 404/1004 才返回 null（→ notFound），其余失败照抛，
 *  交给路由错误边界，不再伪装成「页面不存在」。 */
const loadPage = cache(async (slug: string): Promise<CustomPage | null> => {
  const url = `/api/v1/pages/${slug}`;
  try {
    return await api.get<CustomPage>(url);
  } catch (e) {
    if (e instanceof ApiError && (e.code === 1004 || e.status === 404)) {
      return null;
    }
    throw e;
  }
});

/** 页面标题用这条页面自己的 title：0201 把 /p/{slug} 写进 sitemap 后复验发现，
 *  落到页面上 `<title>` 仍是全站同一个「站名 · 后缀」——爬虫拿到一串同名页。 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadPage(slug);
  return page ? { title: page.title } : {};
}

export default async function CustomPageView({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { dict } = await getDict();
  const [page, helpDocs] = await Promise.all([
    loadPage(slug),
    loadHelpDocs(),
  ]);
  if (!page) notFound();
  // 帮助文档（doc_group 非空）与普通自定义页分流：前者给「帮助中心 › 分组」
  // 面包屑和回帮助中心的链接，不再打「自定义页面」这个后台口径眉标
  const help = helpDocs.find((d) => d.slug === slug);
  const helpGroups = dict.help.groups as Record<string, string>;
  const groupLabel = help
    ? (helpGroups[help.group] ?? help.group)
    : "";
  return (
    <div className="flex flex-col gap-4">
      {help && (
        <nav
          className="flex flex-wrap items-center gap-1 text-sm text-sub"
          aria-label={dict.review.ariaBreadcrumb}
        >
          <Link href="/help" className="text-link hover:underline">
            {dict.help.title}
          </Link>
          <span aria-hidden>›</span>
          <span>{groupLabel}</span>
        </nav>
      )}
      {/* 页头走 PageHeader：样图这页是「自定义页面 / <标题>」+ 右侧
          最后更新徽章。正文面板里不再重复标题（同一层只留一个 h1，
          评审 §「区块标题层级唯一」）。帮助文档不套「自定义页面」眉标。 */}
      <PageHeader
        eyebrow={help ? undefined : dict.page.eyebrow}
        title={page.title}
        sub={help ? undefined : dict.page.origin}
        aside={
          <span className="sticker">
            {dict.page.updatedAt} {page.updated_at.slice(0, 10)}
          </span>
        }
      />
      <div className={PANEL_BRAND}>
        {/* 后端已 ammonia 消毒（剥 script/事件属性/js 协议），管理富文本注水；
         *  M6.3：长文排版——38em 行宽 + table/pre/img 移动兜底（.longform） */}
        <div
          className="home-news-modal__body longform"
          dangerouslySetInnerHTML={{ __html: page.body }}
        />
      </div>
    </div>
  );
}
