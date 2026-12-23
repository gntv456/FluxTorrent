"use client";

import { useEffect } from "react";
import Link from "next/link";

import { EmptyState } from "@/components/ui/empty-state";
import { useI18n } from "@/i18n/client";

/** 运行时错误页（2026-10-03 新建，client 组件——Next 要求）。
 *
 * 为什么需要：此前全站没有 error.tsx，任何未捕获的渲染异常都落在
 * Next.js 内置错误页（同 404 页：硬编码白底、无站点壳、无重试按钮）。
 * 夜间用户看到的是一整页白屏 + 一行英文。
 *
 * 注意与 not-found.tsx 的分工：
 *   - not-found  = 404（路由不存在，RSC，可静态）
 *   - error      = 渲染/数据异常（必须 client，须提供 reset 重试）
 * 两者此前都缺，夜间都是刺眼白页。
 */
export default function GlobalRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { dict } = useI18n();
  useEffect(() => {
    // digest 是 Next 服务端日志关联 ID，前端只上报不上报堆栈（不泄内部路径）
    console.error("[route-error]", error.digest ?? error.message);
    // 2026-12-04 巡检 P2-13：发版后旧页面 chunk 持旧 Server Action ID 提交，
    // 服务端抛 "Failed to find Server Action"（E673/E674）。
    // ⚠️ 生产下该原文案**不会进浏览器**：RSC 序列化服务端错误时 message
    // 被替换为省略文案（react-server-dom-webpack prod build 的防泄漏行为），
    // 只留 digest——所以不能用 error.message.includes() 识别（dev 才有效）。
    // 改用「服务端错误（digest 存在）+ SW 版本过期」组合判定：发版必然
    // 换 NEXT_PUBLIC_SW_VERSION（web.Dockerfile BUILD_VERSION → SW ?v=），
    // 正在运行的 SW 注册 URL 里的版本号落后于页面 bundle 内联的版本号
    // = 浏览器持旧部署 = reload 一次就能拿到新 action 表。reload 由
    // FLUX_SW_ACTIVATED 消息触发（layout.tsx 既有通道），这里只负责
    //「进错误页时主动触发一次 SW 更新检查」+ sessionStorage 防循环。
    if (error.digest) {
      try {
        if (!sessionStorage.getItem("fluxSaReloaded")) {
          sessionStorage.setItem("fluxSaReloaded", "1");
          navigator.serviceWorker?.getRegistration?.().then((reg) => {
            // update() 让浏览器重新拉 sw.js——?v= 变了会走
            // updatefound→SKIP_WAITING→FLUX_SW_ACTIVATED→reload 链；
            // 版本没变则无事发生，用户仍停留在本错误页可手动重试。
            reg?.update().catch(() => {});
          }).catch(() => {});
        }
        return;
      } catch {
        /* sessionStorage/privacy 不可用：跳过自愈，走常规错误页 */
      }
    } else {
      // 纯客户端错误清除标记：下次 Action 失配仍能自愈一次
      try {
        sessionStorage.removeItem("fluxSaReloaded");
      } catch {
        /* 同上 */
      }
    }
  }, [error]);

  return (
    <main
      id="main-content"
      className="grid min-h-[60vh] place-items-center px-4"
    >
      <div className="w-full max-w-md">
        <EmptyState
          icon="warning"
          title={dict.common.errorTitle}
          desc={dict.common.errorDesc}
          action={
            <div className="flex justify-center gap-2">
              <button
                type="button"
                onClick={reset}
                className="ui-btn ui-btn--primary"
              >
                {dict.common.retry}
              </button>
              {/* 站内导航必须用 Link（<a href="/…"> 会挂
                  no-html-link-for-pages 致命错误，记忆里的老坑） */}
              <Link href="/" className="ui-btn ui-btn--secondary">
                {dict.common.backHome}
              </Link>
            </div>
          }
        />
        {/* 0503：报修凭据链——digest 展示 + 联系通道，用户反馈时
            可引用 ID（此前 digest 只进 console，用户无从转述） */}
        <p className="mt-2 text-center text-xs text-sub">
          {dict.common.errorRefId}:{" "}
          <code className="font-mono">{error.digest ?? "-"}</code>
          {" · "}
          <Link href="/mail?v=tickets" className="text-link">
            {dict.common.errorReport}
          </Link>
        </p>
      </div>
    </main>
  );
}
