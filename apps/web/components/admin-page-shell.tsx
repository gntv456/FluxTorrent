"use client";

import { useCallback } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n/client";
import { AdminAccess, useAdminDirectory } from "./use-admin-directory";
import { AdminReadStatus } from "./admin-read";
import { AdminShell } from "@/components/admin-shell";

/**
 * 独立管理页（`/admin/forums`、`/admin/settings`、`/admin/users/[id]`）共用的
 * 外壳加载器。
 *
 * 为什么单独抽一层：这些页面是独立路由而非 `/admin?tool=` 的页签，需要各自
 * 拉一次 `/admin/staffpanel` 才能渲染左侧导航 —— 原先 `/admin/forums` 内联了
 * 一份，`/admin/settings` 干脆没有，导致进设置页之后无法用导航跳到别的工具。
 *
 * 导航动作一律**整页跳转**：独立页与主面板之间不存在可共享的客户端路由状态，
 * 让 URL 保持唯一真相，避免「本地 tool 状态」和地址栏脱节。
 *
 * 页头三槽（对齐样图 § 各后台页）：独立页的标题/副标题/右侧动作与主面板
 * 默认值（当前工具名 / 分组·说明 / 身份药丸）不同，由调用方传入覆盖。
 */
export function AdminPageShell({
  active,
  badges,
  headTitle,
  headSub,
  headAside,
  children,
}: {
  /** 当前高亮的 tab_key（如 "forums" / "settings"） */
  active: string;
  badges?: Record<string, number>;
  headTitle?: React.ReactNode;
  headSub?: React.ReactNode;
  headAside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { dict } = useI18n();
  const directory = useAdminDirectory();
  const { entries, role, classId, error, retry, specialist } = directory;
  const allowed = directory.can(active);

  const onTool = useCallback(
    (t: string) => {
      const e = entries.find((x) => x.tab_key === t);
      // 条目缺失（导航尚未加载完）时回落到标准查询串，不至于点不动
      if (!e || !e.url.startsWith("/")) {
        window.location.href = `/admin?tool=${encodeURIComponent(t)}`;
        return;
      }
      window.location.href = e.url;
    },
    [entries],
  );

  return (
    <AdminShell
      entries={entries}
      tool={active}
      onTool={onTool}
      badges={badges ?? {}}
      role={role}
      classId={classId}
      headTitle={headTitle}
      headSub={allowed ? headSub : undefined}
      headAside={allowed && !specialist ? headAside : undefined}
      specialist={specialist}
    >
      {error === "network" ? <AdminReadStatus failed retry={retry} /> :
        !directory.ready && !error ?
          <AdminReadStatus failed={false} retry={retry} /> :
        allowed ? (
          <AdminAccess.Provider value={directory.permissions}>
            {children}
          </AdminAccess.Provider>
        ) : (
          <div role="alert"
            className="brand-panel flex flex-wrap items-center gap-3 p-4">
            {dict.admin.toolUnavailable}
            <Link className="ui-btn ui-btn--secondary" href="/">
              {dict.uxOpt.backHome}
            </Link>
          </div>
        )}
    </AdminShell>
  );
}
