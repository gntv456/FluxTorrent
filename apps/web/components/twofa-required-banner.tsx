import Link from "next/link";
import type { Security2faDict } from "@/i18n/zh-CN";

/**
 * 受限会话引导横幅（V-08）：账号持有高危权限但未开两步验证时，服务端只放行
 * 「开启两步验证 / 登出 / 自身信息」，其余接口一律 400 —— 用户会看到满页
 * 报错却不知道原因。这里在页顶把原因和出口说清楚。
 *
 * 服务端组件：`restricted` 与文案都由 (main) 布局传入（布局本来每个页面就请求
 * `/me/overview`，复用同一个 GET，不新增往返）。样式与维护横幅同一套令牌。
 */
export function TwofaRequiredBanner({
  t,
}: {
  t: Pick<Security2faDict, "requiredBanner" | "requiredBannerLink">;
}) {
  return (
    <div
      role="alert"
      className="border-b border-[var(--warning-border)]
        bg-[var(--warning-soft)] px-4 py-2 text-center
        text-sm text-[var(--warning-text)]"
    >
      {t.requiredBanner}{" "}
      <Link href="/my?tab=security" className="font-bold underline">
        {t.requiredBannerLink}
      </Link>
    </div>
  );
}
