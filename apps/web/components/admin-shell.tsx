"use client";

import Link from "next/link";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";
import { PageHeader } from "@/components/ui/page-header";
import {
  AdminNavGroups,
  NAV_SUBGROUPS,
  splitSubGroups,
  type NavGroup,
} from "./admin-nav-groups";
import { useAdminSearch } from "./use-admin-search";
import { toolScore } from "@/lib/admin-find";
import { fmt } from "@/i18n/config";
import { classNameOf, useClassNames } from "@/lib/hooks/use-class-names";
/** 管理面板条目（后端 /admin/staffpanel 返回，已按 min_class 过滤） */
export interface PanelEntry {
  section: string;
  name: string;
  url: string;
  info: string;
  tab_key: string;
  min_class: number;
}

/** 职能分组顺序（不是权限等级顺序） */
export const SECTION_ORDER = [
  "dashboard",
  "moderation",
  "users",
  "content",
  "ops",
  "system",
] as const;

/**
 * 管理后台外壳：页头卡片 + 左侧常驻职能导航 + 右侧内容区。
 *
 * 对齐样图 § 管理后台（2026-10-17）：
 *  - 页头 = PageHeader 卡片（眉标「后台 / 当前工具」+ 标题 + 副标题
 *    「分组 · 条目说明」+ 右侧身份药丸），与全站已对齐页面同一原语；
 *  - 侧栏 = 白卡片（标题「后台职能导航」+ 全局搜索 Ctrl/⌘+K + 分组导航），
 *    搜索从顶栏挪进侧栏——顶栏位置让给页头卡片；
 *  - 大组内按 NAV_SUBGROUPS 再分二级子分类（admin-nav-groups.tsx）。
 * 侧栏导航是管理端唯一入口（面板内原有的 35 颗药丸按钮行已删）。
 *
 * 导航文案：`name` / `info` 存在 DB（`staff_panel_entries`），DB 值即
 * **zh-CN 的权威文案**；`en` / `zh-TW` 由 i18n 的 `adminNav[tab_key]` 覆盖，
 * 取不到时回落 DB 值 —— 这样新增工具只在 DB 插一行也能立刻可用（显示中文），
 * 不会渲染成空白。见 i18n/*.ts 的 adminNav 段。
 */
export function AdminShell({
  entries,
  tool,
  onTool,
  badges,
  role,
  classId,
  children,
  headTitle,
  headSub,
  headAside,
  specialist,
}: {
  entries: PanelEntry[];
  tool: string;
  /** 选中工具；带触发事件（鼠标 / 键盘），见 useAdminTool */
  onTool: (t: string, ev: React.MouseEvent<HTMLButtonElement>) => void;
  badges: Record<string, number>;
  role: string;
  classId?: number;
  children: React.ReactNode;
  /** 覆盖页头标题（默认=当前工具名）；独立页传自己的页面名 */
  headTitle?: React.ReactNode;
  /** 覆盖页头副标题（默认=「分组 · 条目说明」） */
  headSub?: React.ReactNode;
  /** 页头右侧追加槽（如「返回后台」按钮） */
  headAside?: React.ReactNode;
  specialist?: boolean;
}) {
  const { dict } = useI18n();
  const a = dict.admin as unknown as Record<string, string>;
  const nav = dict.adminNav as unknown as Record<
    string,
    { label: string; tip: string } | undefined
  >;
  // 徽章优先显示真实等级名（user_classes.name，站长可改；名单来自
  // 公开等级端点，请求失败回落职务角色名）
  const classNames = useClassNames();
  const classLabel = classNameOf(classNames, classId);
  const ROLE_LABEL: Record<string, string> = {
    sysop: a.roleSysop,
    administrator: a.roleAdmin,
    moderator: a.roleModerator,
  };
  const [q, setQ] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const { desktop, mobile } = useAdminSearch(
    navOpen, setNavOpen, !!entries.length,
  );

  /** 分组标题：i18n 缺失时回落 section key（英文），不留中文兜底 */
  const LABEL: Record<string, string> = {
    dashboard: a.sectionDashboard ?? "dashboard",
    moderation: a.sectionModeration ?? "moderation",
    users: a.sectionUsers ?? "users",
    content: a.sectionContent ?? "content",
    ops: a.sectionOps ?? "ops",
    system: a.sectionSystem ?? "system",
  };

  /** 导航文案：i18n 优先，回落 DB 文案（DB 即 zh-CN 权威值） */
  const labelOf = (e: PanelEntry) => nav[e.tab_key]?.label ?? e.name;
  const tipOf = (e: PanelEntry) => nav[e.tab_key]?.tip ?? e.info;

  const kw = q.trim().toLowerCase();
  const subLabels = a.navSubs as unknown as Record<string, string>;
  const found = kw ? entries.map(e => {
    const sub = NAV_SUBGROUPS[e.section]?.find(([, keys]) =>
      keys.includes(e.tab_key));
    const context = [LABEL[e.section], sub && subLabels[sub[0]], tipOf(e)];
    return { e, score: toolScore(
      dict.admin.toolAliases, e, kw, labelOf(e), context.join(" "),
    ) };
  }).filter(hit => hit.score).sort((a,b) => b.score-a.score) : [];
  const grouped: NavGroup[] = kw
    ? found.length ? [{ key: "results", label: a.navSearchLabel,
        items: found.map(hit => hit.e) }] : []
    : SECTION_ORDER.map((key) => {
    const items = entries.filter(e => e.section === key);
    return {
      key,
      label: LABEL[key] ?? key,
      items,
      ...splitSubGroups(key, items, labelOf),
    };
  }).filter((g) => g.items.length > 0);

  // 页头：当前工具条目（overview 等也有 DB 条目）；条目缺失（加载失败/
  // 直接深链到未登记工具）时回落面板总标题，不留空白页头。
  const cur = entries.find((e) => e.tab_key === tool);
  const headLabel = cur ? labelOf(cur) : a.panelTitle;
  const headTip = cur
    ? `${LABEL[cur.section] ?? cur.section} · ${tipOf(cur)}`
    : undefined;

  const matches = grouped.reduce((n, g) => n + g.items.length, 0);
  const select = (key: string, ev: React.MouseEvent<HTMLButtonElement>) => {
    setQ("");
    setNavOpen(false);
    onTool(key, ev);
  };
  // 两种尺寸共用搜索规则，抽屉只在打开时挂载。
  const navBody = (inputRef: typeof desktop) => (
    <>
      <div className="sticky top-0 z-10 bg-[var(--surface-card)] px-1 pb-2">
        <div className="flex items-center gap-1">
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            e.currentTarget.closest("nav")?.scrollTo({ top: 0 });
            setQ(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const list = e.currentTarget.closest("nav")!;
            const first = list.querySelector<HTMLButtonElement>(".ux-nav-item");
            if (first && (e.key === "ArrowDown" || (kw && e.key === "Enter"))) {
              e.preventDefault();
              if (e.key === "ArrowDown") first.focus();
              else first.click();
            }
            if (e.key === "Escape" && q) {
              e.stopPropagation();
              setQ("");
            }
          }}
          placeholder={a.navSearchPlaceholder}
          aria-label={a.navSearchLabel}
          className="min-h-11 min-w-0 flex-1 rounded-[var(--r-sm)] border
            border-line bg-[var(--surface-page)] px-2 text-xs outline-none
            focus:border-[var(--focus-ring)]"
        />
        {q && (
          <button className="size-11 shrink-0 rounded-full text-lg"
            aria-label={a.clearTools}
            onClick={() => { setQ(""); inputRef.current?.focus(); }}>
            ×
          </button>
        )}
        </div>
        <span role="status" className="text-xs text-sub">
          {kw && matches > 0 && fmt(a.toolMatches, { n: matches })}
        </span>
      </div>
      <AdminNavGroups
        grouped={grouped} badges={badges} tool={tool}
        onTool={select}
        kwEmpty={kw === ""}
        labelOf={labelOf}
        tipOf={tipOf}
        navEmpty={a.navEmpty}
        subLabels={subLabels}
      />
    </>
  );

  return (
    <div className="flex flex-col gap-3">
      {/* 页头卡片（对齐全站 PageHeader；h1=当前工具名，对读屏即页面身份）。
          独立页（设定/论坛/用户详情）可用 headTitle/headSub/headAside 覆盖。 */}
      <PageHeader
        eyebrow={specialist ? a.navToggle : `${a.crumbAdmin} / ${headLabel}`}
        title={headTitle ?? headLabel}
        sub={headSub ?? headTip}
        aside={
          <>
            {headAside}
            {specialist && (
              <Link className="ui-btn ui-btn--secondary" href="/">
                {dict.uxOpt.backHome}
              </Link>
            )}
            {/* 2026-12-09：无权限用户（staffpanel 403）拿不到等级与职务，身份
                药丸两个标签都是空——此前渲染成空心蓝胶囊，现在整颗不渲染。 */}
            {(classLabel || ROLE_LABEL[role]) && (
              <span
                className="shrink-0 rounded-full bg-[var(--accent-soft)] px-3
                  py-1 text-xs font-bold text-[var(--text-brand)]"
                title={
                  ROLE_LABEL[role]
                    ? a.roleTitle.replace("{role}", ROLE_LABEL[role]!)
                    : undefined
                }
              >
                {classLabel ? `${classId} ${classLabel}` : ROLE_LABEL[role]}
              </span>
            )}
            {entries.length > 0 && <button
              onClick={() => setNavOpen(!navOpen)}
              aria-expanded={navOpen}
              className="min-h-11 rounded-[var(--r-md)] border
                border-line px-3 text-sm font-bold lg:hidden"
            >
              {a.navToggle}
            </button>}
          </>
        }
      />

      <div className="flex flex-col gap-4 lg:flex-row">
        {entries.length > 0 && <nav
          aria-label={a.navAriaLabel}
          className="ux-tool-nav hidden w-[250px] shrink-0 lg:block lg:sticky
            lg:top-[84px] lg:max-h-[calc(100vh-108px)] lg:self-start
            lg:overflow-y-auto lg:pr-1"
        >
          {/* 侧栏白卡片（样图 § ucp-side）：标题 + 全局搜索 + 分组导航 */}
          <div
            className="rounded-[var(--r-md)] border border-line
              bg-[var(--surface-card)] p-2 shadow-[var(--shadow-card)]"
          >
            <p className="px-2 py-1 text-xs font-bold text-ink">{a.navTitle}</p>
            {navBody(desktop)}
          </div>
        </nav>}
        {/* M2：移动端管理导航从「内联展开顶出内容」改左侧滑入抽屉
            （复用 navdrawer 骨架；条目是 onTool button 而非路由 link） */}
        {navOpen && (
          /* 手写 fixed 抽屉缺 Esc / 焦点陷阱 / portal（2026-10-16 普查）；
             与移动导航抽屉同形态，统一收进 Modal 的右侧抽屉档 */
          <Modal
            open
            onClose={() => setNavOpen(false)}
            title={a.navAriaLabel}
            align="right"
            size="sm"
          >
            <nav className="ux-tool-nav lg:hidden" aria-label={a.navAriaLabel}>
              {navBody(mobile)}
            </nav>
          </Modal>
        )}
        <div className="admin-panel-content min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
