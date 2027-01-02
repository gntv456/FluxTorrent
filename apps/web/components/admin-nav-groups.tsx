"use client";

import { useState } from "react";
import { useCurrentTool } from "./use-admin-search";
import { Icon } from "@/components/icons";
import type { PanelEntry } from "./admin-shell";

/** Subgroups keep server order. Unclassified tools go into loose. */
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
    ["opsSettings", ["settings", "ai", "menu", "homelayout", "viewlayout"]],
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
  /** 选中工具；带触发事件，便于区分鼠标点击与键盘回车（detail === 0） */
  onTool: (t: string, ev: React.MouseEvent<HTMLButtonElement>) => void;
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
  const current = useCurrentTool(grouped, tool, kwEmpty, setManualOpen);
  const itemRow = (e: PanelEntry, deep: boolean) => {
    const active = tool === e.tab_key;
    const n = badges[e.tab_key] ?? 0;
    return (
      <button
        key={e.tab_key}
        ref={active ? current : undefined}
        onKeyDown={event => {
          if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
          event.preventDefault();
          const el = event.currentTarget;
          const nav = el.closest("nav")!;
          const list = [...nav.querySelectorAll<HTMLButtonElement>(
            ".ux-nav-item",
          )];
          const i = list.indexOf(el) + (event.key === "ArrowUp" ? -1 : 1);
          if (i < 0) nav.querySelector("input")?.focus();
          else list[i]?.focus();
        }}
        onClick={(event) => onTool(e.tab_key, event)}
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
        <span className="min-w-0 break-words">{labelOf(e)}</span>
        {!kwEmpty && <span className="w-full text-xs font-normal text-sub">
          {tipOf(e)}
        </span>}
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
        if (!kwEmpty) return (
          <div className="ux-tool-results flex flex-col gap-1" key={g.key}>
            {g.items.map(e => itemRow(e, false))}
          </div>
        );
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
              disabled={!kwEmpty}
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
        <p role="status" className="px-2 text-xs text-sub">{navEmpty}</p>
      )}
    </div>
  );
}
