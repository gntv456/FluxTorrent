import Link from "next/link";
import { cache } from "react";

import { getDict } from "@/i18n/server";
import { api } from "@/lib/api-client";

/**
 * 受限会话守卫（V-08 配套）：账号持有高危权限但未开两步验证时，后端只放行
 * 「开启两步验证 / 登出 / 自身信息」，其余接口一律 400（1002）。各页面的
 * 二次探测只认 404，这个 400 就被当成「后端故障」抛进了全站错误页
 * （2026-12-17 论坛主题页实例）。用法（RSC 页面顶部，接在 requireModule 之后）：
 *
 *   const gate = await requireActiveSession();
 *   if (gate) return gate;
 *
 * 判据不走错误文案：`/me/overview` 在放行清单里，它的 `twofa_restricted`
 * 字段是后端对受限态的权威声明。取数走 getMeOverview()——(main) 布局渲染
 * 受限横幅用的是同一个被 cache 的函数，RSC 同请求内只发一次 GET
 * （api.get 缺省 no-store，不参与 Next 的 fetch 记忆化，裸调两次就是两跳）。
 * 取不到（未登录/网络）一律放行，交由各页面原有的 401/404 口径处理。
 */
export interface MeOverview {
  id?: number;
  username?: string;
  class_name?: string;
  uploaded?: number;
  downloaded?: number;
  spark_balance?: number;
  seeding?: number;
  hr_unresolved?: number;
  avatar_url?: string | null;
  /** V-08：持有高危权限但未开两步验证（受限会话） */
  twofa_restricted?: boolean;
}

export const getMeOverview = cache(async (): Promise<MeOverview | null> => {
  try {
    return await api.get<MeOverview>("/api/v1/me/overview");
  } catch {
    return null;
  }
});

export async function getTwofaRestricted(): Promise<boolean> {
  return (await getMeOverview())?.twofa_restricted === true;
}

export async function requireActiveSession(): Promise<React.ReactNode | null> {
  if (!(await getTwofaRestricted())) return null;
  const { dict } = await getDict();
  const t = dict.security2fa;
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center" role="alert">
      <p className="text-4xl" aria-hidden>
        🔐
      </p>
      <h1 className="mt-4 text-lg font-semibold">{t.requiredBanner}</h1>
      <Link href="/my?tab=security" className="text-link underline">
        {t.requiredBannerLink}
      </Link>
    </div>
  );
}
