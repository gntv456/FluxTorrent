"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import type { PanelEntry } from "./admin-shell";

/** 折叠分组渲染（从 admin-shell 按域拆出，300 行门禁）。
 *  AdminNavGroups 左侧导航的分组体：三态折叠 + 待办徽章 + 条目按钮。
 *  二级子分类（NAV_SUBGROUPS）：大组按职能再分组，对齐样图 § 后台职能导航
 *  （内容/用户/运营/系统四个大组的工具数 15~24，平铺太长）。
 *  子分类**恒定展开**（样图默认态即展开）——折叠交给分组级，避免两级
 *  折叠状态互相打扰；子分类里未登记的 tab_key 走 loose 平铺回退，
 *  新工具进 DB 后不会因为没登记而消失。 */

/** [子类 id, [tab_key…]]；id 同时是 i18n `admin.navSubs` 的键。
 *  ⚠️ 子类**内**的展示顺序由 DB `staff_panel_entries.sort` 决定
 *  （splitSubGroups 用 items.filter 保留后端排序），不是这里的登记顺序；
 *  这里的顺序只决定子类标题的先后。登记顺序仍按展示顺序写，便于对照
 *  迁移 0575 的 sort。长数组按行拆写（行宽 ≤80 门禁）。 */
export const NAV_SUBGROUPS: Record<string, [string, string[]][]> = {
  content: [
    [
      "contentSite",
      [
        "torrents", "cats", "tagdict", "sections", "content", "ads",
        "userfields",
      ],
    ],
    ["contentForum", ["forums", "polls", "embedrules"]],
    ["contentHonor", ["medals", "subawards"]],
    ["contentDoc", ["wiki", "pages", "faq", "rules", "terms"]],
  ],
  users: [
    [
      "usersAccount",
      [
        "users", "adduser", "resetpass", "warned", "deldisabled",
        "notconnect", "uploaders", "applications",
      ],
    ],
    [
      "usersReward",
      ["incrementbulk", "invites", "attendance", "roles", "gacha"],
    ],
    ["usersSecurity", ["ipcheck", "hrpardon"]],
    ["usersConfig", ["classes", "userlogs"]],
  ],
  ops: [
    ["opsSettings", ["settings", "menu", "homelayout", "viewlayout"]],
    [
      "opsOutreach",
      ["staffmess", "mail", "emailbans", "opsbroadcast", "onboarding"],
    ],
    [
      "opsPromo",
      [
        "freeleech", "p2tools", "promoops", "economy", "contractstats",
        "donateorders", "fundings",
      ],
    ],
    ["opsFun", ["exams", "tasks", "jixiao", "props", "arcade", "flxlottery"]],
  ],
  system: [
    [
      "sysMaint",
      [
        "stats", "seedstats", "dbstats", "syslog", "audit", "clearcache",
        "cleanup", "ops",
      ],
    ],
    ["sysNet", ["trackers", "agentrules", "agents", "locations"]],
    ["sysAccess", ["testip", "maxlogin", "emaildomains", "regquiz", "bans"]],
    ["sysPerm", ["perm", "plugins", "panelentries"]],
  ],
};

/**
 * 分组 / 二级子类的线性 SVG 图标（统一走 @/components/icons，禁止 emoji）。
 * 未登记的 key 回落通用图标，新工具进 DB 后不会因为没有图标而消失。
 */
const GROUP_ICON: Record<string, string> = {
  dashboard: "gauge",
  moderation: "shield",
  users: "users",
  content: "library",
  ops: "chartBar",
  system: "settings",
};

const SUB_ICON: Record<string, string> = {
  contentSite: "library",
  contentForum: "forums",
  contentHonor: "medal",
  contentDoc: "book",
  usersAccount: "user",
  usersSecurity: "shield",
  usersReward: "gift",
  usersConfig: "settings",
  opsSettings: "settings",
  opsOutreach: "mail",
  opsPromo: "spark",
  opsFun: "exam",
  sysMaint: "chartBar",
  sysNet: "globe",
  sysAccess: "lock",
  sysPerm: "shield",
};

export interface NavGroup {
  key: string;
  label: string;
  items: PanelEntry[];
  /** 二级子分类（有定义的大组才非空） */
  subs?: { key: string; label: string; items: PanelEntry[] }[];
  /** 未登记进任何子分类的条目：平铺在分组末尾（新工具不消失） */
  loose?: PanelEntry[];
}

/** 按 NAV_SUBGROUPS 切分一个大组内的条目（顺序 = 登记顺序，空子类剔除） */
export function splitSubGroups(
  section: string,
  items: PanelEntry[],
  labelOf: (e: PanelEntry) => string,
): Pick<NavGroup, "subs" | "loose"> {
  const defs = NAV_SUBGROUPS[section];
  if (!defs) return {};
  const subs = defs
    .map(([key, keys]) => ({
      key,
      label: key,
      items: items.filter((e) => keys.includes(e.tab_key)),
    }))
    .filter((s) => s.items.length > 0);
  const covered = new Set(subs.flatMap((s) => s.items.map((e) => e.tab_key)));
  const loose = items.filter((e) => !covered.has(e.tab_key));
  return { subs, loose };
}

/**
 * 三态折叠：manualOpen[key] 未设置 = 自动（只展开当前工具/有待办徽章的
 * 分组，徽章收起后分组头仍显示聚合数）；显式 true/false 为手动覆盖。
 * 搜索中全部展开（结果要跨分组可见）。⚠️ 展开判定不能写成
 * `!manualOpen[key]`——初始 {} 会让六个组全展开，折叠默认形同虚设。
 */
export function AdminNavGroups({
  grouped,
  badges,
  tool,
  onTool,
  kwEmpty,
  labelOf,
  tipOf,
  navEmpty,
  subLabels,
}: {
  grouped: NavGroup[];
  badges: Record<string, number>;
  /** 当前工具 tab_key（决定自动展开哪个分组） */
  tool: string;
  onTool: (t: string) => void;
  /** 搜索关键词为空（true=折叠态生效；false=全展开） */
  kwEmpty: boolean;
  labelOf: (e: PanelEntry) => string;
  tipOf: (e: PanelEntry) => string;
  /** 搜索无命中提示文案 */
  navEmpty: string;
  /** 二级子分类文案（i18n admin.navSubs，缺省回落 id） */
  subLabels: Record<string, string>;
}) {
  const [manualOpen, setManualOpen] = useState<Record<string, boolean>>({});
  /** 单行条目按钮；deep=子分类内的缩进档 */
  const itemRow = (e: PanelEntry, deep: boolean) => {
    const active = tool === e.tab_key;
    const n = badges[e.tab_key] ?? 0;
    return (
      <button
        key={e.tab_key}
        onClick={() => onTool(e.tab_key)}
        title={tipOf(e)}
        aria-current={active ? "page" : undefined}
        className={`ux-nav-item flex min-h-11 items-center justify-between
          gap-2 rounded-[var(--r-md)] text-left text-[0.8125rem] transition ${
            deep ? "pl-7 pr-2" : "px-2"
          } ${
            active
              ? "is-active font-bold"
              : "text-sub hover:bg-[var(--surface-raised)]"
          }`}
      >
        {active ? <span className="ux-nav-item__bar" aria-hidden /> : null}
        <span className="truncate">{labelOf(e)}</span>
        {/* B4-10：徽标只在真实待办数 > 0 时渲染；无数据不造数 */}
        {n > 0 && (
          <span className="ux-nav-badge shrink-0 rounded-full px-1.5 text-xs">
            {n}
          </span>
        )}
      </button>
    );
  };
  return (
    <div className="flex flex-col gap-3">
      {grouped.map((g) => {
        const groupBadges = g.items.reduce(
          (s, e) => s + (badges[e.tab_key] ?? 0),
          0,
        );
        const expanded =
          !kwEmpty ||
          (manualOpen[g.key] ??
            (g.items.some((e) => e.tab_key === tool) || groupBadges > 0));
        return (
          <div key={g.key}>
            <button
              type="button"
              onClick={() =>
                setManualOpen((f) => ({ ...f, [g.key]: !expanded }))
              }
              aria-expanded={expanded}
              className="ux-nav-group mb-1"
            >
              <span className="ux-nav-group__label">
                <Icon
                  name={GROUP_ICON[g.key] ?? "menu"}
                  size={14}
                  className="ux-nav-group__icon"
                />
                <span>{g.label}</span>
              </span>
              <span className="flex items-center gap-1">
                {!expanded && groupBadges > 0 && (
                  <span
                    className="ux-nav-badge shrink-0 rounded-full
                      px-1.5 text-xs"
                  >
                    {groupBadges}
                  </span>
                )}
                <Icon
                  name={expanded ? "chevronDown" : "chevronRight"}
                  size={14}
                />
              </span>
            </button>
            {expanded && (
              <div className="flex flex-col gap-0.5">
                {g.subs?.map((s) => (
                  <div key={s.key}>
                    <div
                      className="mx-1 mb-0.5 mt-1.5 flex items-center gap-1.5
                        rounded-[5px] bg-[var(--surface-raised)] px-2 py-1
                        text-xs font-extrabold tracking-wider
                        text-[var(--text-brand)]"
                    >
                      <span
                        className="inline-block h-[11px] w-[3px]
                          rounded-[2px] bg-[var(--sky)]"
                      />
                      <span className="ux-nav-sub">
                        <Icon
                          name={SUB_ICON[s.key] ?? "folder"}
                          size={12}
                          className="ux-nav-sub__icon"
                        />
                        <span>{subLabels[s.key] ?? s.label}</span>
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {s.items.map((e) => itemRow(e, true))}
                    </div>
                  </div>
                ))}
                {g.loose?.map((e) => itemRow(e, false))}
                {!g.subs && g.items.map((e) => itemRow(e, false))}
              </div>
            )}
          </div>
        );
      })}
      {grouped.length === 0 && (
        <p className="px-2 text-xs text-sub">{navEmpty}</p>
      )}
    </div>
  );
}
