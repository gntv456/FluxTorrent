"use client";

/**
 * 管理后台总览面板（从 app/(main)/admin/page.tsx 按域拆出）：
 * 待办队列磁贴 + 站点数据 + 服务健康 + 最近操作。数据由管理页注入。
 */

import { useI18n } from "@/i18n/client";
import { dateLocale, fmt } from "@/i18n/config";
import { EmptyState } from "@/components/ui/empty-state";
import type { PanelEntry } from "@/components/admin-shell";
import { Icon } from "@/components/icons";
import { AdminColdstart } from "./admin-coldstart";
const CARD =
  "rounded-[var(--r-md)] border border-line bg-[var(--surface-card)]";
const DOT = "inline-block h-2 w-2 rounded-sm";

import type {
  AuditRow,
  Overview,
  StatsData,
} from "./admin-shared";

export function AdminOverviewPanel({
  ov,
  stats,
  entries, badges, hasAppeals, hasMail,
  classId,
  audit,
  onOpen,
}: {
  ov: Overview | null;
  stats: StatsData | null;
  entries: PanelEntry[];
  classId?: number;
  badges: Record<string, number>;
  hasAppeals: boolean;
  hasMail: boolean;
  audit?: AuditRow[];
  onOpen: (tool: string) => void;
}) {
  const { dict, locale } = useI18n();
  const a = dict.admin as unknown as Record<string, string>;
  const u = dict.uxOpt;
  const masu = ov?.masu ?? 0;
  const mau = ov?.mau ?? 0;
  const masuRate = mau > 0 ? Math.round((masu / mau) * 100) : 0;
  const uptimeH = stats ? Math.max(1, Math.round(stats.uptime_secs / 3600)) : 0;
  const queue = [
    ["reviews", a.pendingReviews, "library", !!ov],
    ["reports", a.openReports, "warning", !!ov],
    ["appeals", a.pendingAppeals, "shield", hasAppeals],
    ["staff-inbox", dict.mail.inbox, "mail", hasMail],
    ["staff-alerts", dict.mail.alerts, "bell", hasMail],
  ] as const;
  const can = (key: string) => entries.some(e => e.tab_key === key);
  const tasks = queue.filter(([key]) => can(key));
  // Keep queue actions above; fill remaining places from this member's
  // directory instead of leaving specialist teams without a starting point.
  const priority = ["users", "torrents", "cheaters", "forums", "rules",
    "settings", "trumps", "hr", "seedstats", "invites", "promoops",
    "applications", "jixiao", "ops", "audit"];
  // 等级仅影响先后次序。每个入口仍须来自当前账号的可用目录。
  const byClass: Record<number, string[]> = {
    91: ["torrents", "uploaders", "autoreview"],
    92: ["users", "trumps", "torrents"],
    93: ["forums", "rules", "users", "cheaters"],
    94: ["users", "applications", "invites", "cats"],
    95: ["applications", "users", "audit", "forums"],
    98: ["ops", "dbstats", "syslog", "audit", "settings", "trackers"],
    99: ["settings", "perm", "roles", "users", "audit", "ops"],
  };
  const keys = new Set([
    ...(byClass[classId ?? 0] ?? []), ...priority,
    ...entries.map(e => e.tab_key),
  ]);
  const shortcuts = [...keys].flatMap(key => {
    const entry = entries.find(e => e.tab_key === key);
    return entry && key !== "overview" && !tasks.some(([k]) => k === key)
      ? [entry] : [];
  }).slice(0, 6);
  const labels = dict.adminNav as Record<string, { label: string }>;
  const site = stats
    ? ([
        [a.users, stats.users],
        [a.torrents, stats.torrents],
        [a.statSeeding, stats.seeding],
        [a.statLeeching, stats.leeching],
        [a.statComments, stats.comments],
        [a.statMessages, stats.messages],
      ] as [string, number][])
    : [];
  return (
    <section className="flex flex-col gap-4">
      {tasks.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-bold text-[var(--text-brand)]">
            {a.queueTitle}
          </h2>
          <div className="ux-admin-queues">
            {tasks.map(([key, label, icon, ready]) => {
              const value = ready ? badges[key] : null;
              const body = (
                <>
                  <span className="flex items-center gap-2 text-sm text-sub">
                    <Icon name={icon} size={16} />{label}
                  </span>
                  <strong className="num flex items-center justify-between">
                    {value == null ? "—" : value}
                    {key === "appeals" && value === 100 && "+"}
                    <Icon name="chevronRight" size={16} />
                  </strong>
                </>
              );
              const cls = `${CARD} p-3 text-left hover:border-[var(--tone-brand)]`;
              const link = entries.find(e => e.tab_key === key)?.url;
              return link?.startsWith("/mail?") ? (
                <a key={key} href={link} className={cls}>{body}</a>
              ) : (
                <button key={key} onClick={() => onOpen(key)} className={cls}>
                  {body}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {shortcuts.length > 0 && (
        <div>
          <h2 className="mb-2 text-sm font-bold text-[var(--text-brand)]">
            {a.quickTools}
          </h2>
          <div className="ux-admin-shortcuts">
          {shortcuts.map(e => (
            <button key={e.tab_key} className={`${CARD} flex items-center
              justify-between gap-2 px-3 py-2 text-left text-sm font-semibold
              text-ink hover:border-[var(--tone-brand)]`}
              onClick={() => onOpen(e.tab_key)}>
              {labels[e.tab_key]?.label ?? e.name}
              <Icon name="chevronRight" size={14}
                className="shrink-0 text-sub" />
            </button>
          ))}
          </div>
        </div>
      )}
      {ov && stats && <AdminColdstart ov={ov} stats={stats}
        can={can} onOpen={onOpen} />}

      {stats && (
        <div>
          <h2 className="mb-2 text-sm font-bold text-[var(--text-brand)]">
            {a.siteTitle}
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
            {site.map(([label, v]) => (
              <div
                key={label}
                className="rounded-[var(--r-md)] border border-line bg-[var(--surface-card)] p-3 text-center"
              >
                <p className="text-xs text-sub">{label}</p>
                <p className="num mt-1 text-xl text-ink">
                  {v.toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {stats && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-[var(--r-md)] border border-line bg-[var(--surface-card)] px-4 py-2.5 text-xs text-sub">
          <span>
            {a.dbLabel}{" "}
            <b className={stats.db === "up"
                ? "text-[var(--tone-success)]" : "text-[var(--danger-text)]"}>
              {stats.db === "up" ? a.statusOk : a.statusBad}
            </b>
          </span>
          <span>
            Redis{" "}
            <b className={stats.redis === "up"
                ? "text-[var(--tone-success)]" : "text-[var(--danger-text)]"}>
              {stats.redis === "up" ? a.statusOk : a.statusBad}
            </b>
          </span>
          <span>{fmt(a.uptime, { n: uptimeH })}</span>
        </div>
      )}

      {ov && (ov.trend?.length || ov.health) && (
        <div className="grid gap-2 md:grid-cols-2">
          <div className={`${CARD} p-4`}>
            <p className="mb-2 text-xs font-bold text-[var(--text-brand)]">
              {a.trendTitle}
            </p>
            {/* 2026-10-03：此前 ov.trend 为空时是 500×220 纯空白框，
                只有左下角图例，看起来像坏了。补「暂无数据」空态。
                P2：14 天全 0 也会画出一排空柱，同样像坏了——按有值判断。 */}
            {ov.trend?.some(([, u, t]) => u > 0 || t > 0) ? (
              <div className="flex h-24 items-end gap-1">
                {(ov.trend ?? []).map(([d, u, t]) => {
                  const max = Math.max(
                    1,
                    ...(ov.trend ?? []).map((x) => Math.max(x[1], x[2])),
                  );
                  return (
                    <div
                      key={d}
                      className="flex flex-1 flex-col justify-end gap-0.5"
                      title={`${d} · ${a.trendReg} ${u} · ${a.trendPub} ${t}`}
                    >
                      <div
                        className="rounded-t bg-[var(--tone-brand-strong)]/70"
                        style={{ height: `${(u / max) * 70}%` }}
                      />
                      <div
                        className="rounded-t bg-[var(--tone-success)]/70"
                        style={{ height: `${(t / max) * 70}%` }}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid h-24 place-items-center">
                <EmptyState icon="ranking" title={a.trendEmpty} compact />
              </div>
            )}
            <p className="mt-1 text-xs text-sub">
              <span className={`mr-2 ${DOT} bg-[var(--tone-brand-strong)]/70`} />
              {a.trendReg}
              <span className={`mx-2 ${DOT} bg-[var(--tone-success)]/70`} />
              {a.trendPub}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {ov.health && (
              <>
                <Stat
                  label={a.healthAliveRate}
                  v={`${ov.health.alive_rate}%`}
                />
                <Stat label={a.healthDead} v={ov.health.dead} />
                <Stat label={a.healthAlive} v={ov.health.alive} />
                <Stat label={a.healthAvgSeeders} v={ov.health.avg_seeders} />
              </>
            )}
            <Stat label={a.wauTitle} v={ov.wau ?? 0} />
            <Stat label={u.masuTitle} v={masu} />
            <Stat label={u.mauTitle} v={mau} />
            <Stat label={u.masuRateTitle} v={`${masuRate}%`} />
          </div>
          <p className="mt-2 text-xs text-sub">{u.masuHint}</p>
        </div>
      )}

      {audit && <div>
        <h2 className="mb-2 text-sm font-bold text-[var(--text-brand)]">
          <button onClick={() => onOpen("audit")}>{a.recentActions} ›</button>
        </h2>
        <div className={`${CARD} rounded-[var(--r-lg)] p-4`}>
          <ul className="flex flex-col divide-y divide-line text-sm">
            {audit.slice(0, 6).map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between py-2"
              >
                <span className="text-xs">
                  {dict.auditLabels[row.action] ?? row.action}
                </span>
                <span className="text-xs text-sub">
                  {fmt(a.actor, { id: row.actor_id ?? "-" })} ·{" "}
                  {new Date(row.created_at).toLocaleString(dateLocale(locale))}
                </span>
              </li>
            ))}
            {audit.length === 0 && (
              <li className="py-4 text-center text-sub">{a.noActivity}</li>
            )}
          </ul>
        </div>
      </div>}
    </section>
  );
}

function Stat({ label, v }: { label: string; v: string | number }) {
  return (
    <div className={`${CARD} p-3 text-center`}>
      <p className="text-xs text-sub">{label}</p>
      <p className="num mt-1 text-xl text-ink">{v}</p>
    </div>
  );
}
