"use client";

import { useI18n } from "@/i18n/client";
import { useAdminRead } from "./admin-read";
import { Icon } from "./icons";

/** Only mounted while a menu is open. The two specialist endpoints have
 * independent guards; neither permission grants access to the staff panel. */
export function StaffLinks({ drawer = false }: { drawer?: boolean }) {
  const { dict } = useI18n();
  const access = useAdminRead<{ perms: string[] }>("/api/v1/me/perms");
  const perms = access.value?.perms ?? [];
  const links = perms.includes("staff.panel")
    ? [["/admin", dict.admin.panelTitle] as const]
    : [
        ...(perms.includes("forums.manage")
          ? [["/admin/forums", dict.adminNav.forums.label] as const] : []),
        ...(perms.includes("seed.stats.view")
          ? [["/admin?tool=seedstats", dict.adminNav.seedstats.label] as const]
          : []),
      ];
  if (access.failed) return (
    <button className="ui-btn ui-btn--secondary" onClick={access.retry}>
      {dict.admin.navToggle} · {dict.common.retry}
    </button>
  );
  return links.map(([href, label]) => (
    <a key={href} href={href}
      className={drawer
        ? "mb-2 flex min-h-11 items-center gap-2 rounded-[var(--r-md)] " +
          "bg-[var(--accent-soft)] px-3 text-sm font-bold " +
          "text-[var(--text-brand)]"
        : "usermenu__staff font-bold"}>
      {drawer && <Icon name="shield" size={16} />}
      {label}
      {drawer && <Icon className="ml-auto" name="chevronRight" size={16} />}
    </a>
  ));
}
