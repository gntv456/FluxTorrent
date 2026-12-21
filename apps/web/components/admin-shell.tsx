"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { Modal } from "@/components/modal";
import { PageHeader } from "@/components/ui/page-header";
import {
  AdminNavGroups,
  splitSubGroups,
  type NavGroup,
} from "./admin-nav-groups";
import { STAFF_CLASS_MIN } from "@/lib/domain/user-class";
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
}: {
  entries: PanelEntry[];
  tool: string;
  onTool: (t: string) => void;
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
}) {
  const { dict } = useI18n();
  const a = dict.admin as unknown as Record<string, string>;
  const ops = dict.adminops;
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
  const inputRef = useRef<HTMLInputElement>(null);

  /** 分组标题：i18n 缺失时回落 section key（英文），不留中文兜底 */
  const LABEL: Record<string, string> = {
    dashboard: a.sectionDashboard ?? "dashboard",
    moderation: a.sectionModeration ?? "moderation",
    users: a.sectionUsers ?? "users",
    content: a.sectionContent ?? "content",
    ops: a.sectionOps ?? "ops",
    system: a.sectionSystem ?? "system",
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // 移动端搜索在抽屉里：先开抽屉，等节点挂载后再聚焦
        const el = inputRef.current;
        if (el && el.offsetParent !== null) {
          el.focus();
        } else {
          setNavOpen(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** 导航文案：i18n 优先，回落 DB 文案（DB 即 zh-CN 权威值） */
  const labelOf = (e: PanelEntry) => nav[e.tab_key]?.label ?? e.name;
  const tipOf = (e: PanelEntry) => nav[e.tab_key]?.tip ?? e.info;

  // 运维三件套（0078）入口：面板条目由 DB 种子驱动，可能未含该项——
  // 面板里恒定补一条「运维」（后端 /admin/version 等按权限校验，无权时面板内报错）
  const opsEntry: PanelEntry = {
    section: "system",
    name: ops.entry,
    url: "/admin?tool=ops",
    info: `${ops.versionTitle} / ${ops.backupsTitle} / ${ops.jobsTitle}`,
    tab_key: "ops",
    min_class: STAFF_CLASS_MIN,
  };
  // 首页排版（0089）/视图布局（E6）：保存端点要 layout.manage（0471 起 98 档），
  // 兜底只给达 min_class 的档位看（0421）；归 ops「站点配置」（0575 IA 收口）
  const homeLayoutEntry: PanelEntry = {
    section: "ops",
    name: dict.homeLayout.title,
    url: "/admin?tool=homelayout",
    info: dict.homeLayout.hint,
    tab_key: "homelayout",
    min_class: 98,
  };
  const viewLayoutEntry: PanelEntry = {
    section: "ops",
    name: dict.viewLayout.title,
    url: "/admin?tool=viewlayout",
    info: dict.viewLayout.hint,
    tab_key: "viewlayout",
    min_class: 98,
  };
  const inject = (list: PanelEntry[], e: PanelEntry): PanelEntry[] =>
    list.some((x) => x.tab_key === e.tab_key) ||
    classId === undefined ||
    classId < e.min_class
      ? list
      : [...list, e];
  const allEntries = inject(
    inject(inject(entries, opsEntry), homeLayoutEntry),
    viewLayoutEntry,
  );

  // 59 条过滤，成本可忽略；不用 useMemo —— 它的依赖（labelOf/tipOf/LABEL
  // 都随渲染重建）只会带来 useEffect 依赖陈旧的风险，换不来实际收益。
  const kw = q.trim().toLowerCase();
  const grouped: NavGroup[] = SECTION_ORDER.map((key) => {
    const items = allEntries.filter(
      (e) =>
        e.section === key &&
        (!kw ||
          `${labelOf(e)}${tipOf(e)}${e.tab_key}`.toLowerCase().includes(kw)),
    );
    return {
      key,
      label: LABEL[key] ?? key,
      items,
      ...splitSubGroups(key, items, labelOf),
    };
  }).filter((g) => g.items.length > 0);

  // 页头：当前工具条目（overview 等也有 DB 条目）；条目缺失（加载失败/
  // 直接深链到未登记工具）时回落面板总标题，不留空白页头。
  const cur = allEntries.find((e) => e.tab_key === tool);
  const headLabel = cur ? labelOf(cur) : a.panelTitle;
  const headTip = cur
    ? `${LABEL[cur.section] ?? cur.section} · ${tipOf(cur)}`
    : undefined;
  const subLabels = a.navSubs as unknown as Record<string, string>;

  // 搜索框与分组导航同处 navBody：桌面侧栏与移动抽屉共用同一份（此前
  // 桌面独有，移动端无搜索；Ctrl+K 也会聚焦到 display:none 的隐藏节点）
  const navBody = (
    <>
      <div className="px-1 pb-2">
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={a.navSearchPlaceholder}
          aria-label={a.navSearchLabel}
          className="min-h-11 w-full rounded-[var(--r-sm)] border
            border-line bg-cloud px-2 text-xs outline-none focus:border-sky"
        />
      </div>
      <AdminNavGroups
        grouped={grouped} badges={badges} tool={tool}
        onTool={(t) => {
          onTool(t);
          setNavOpen(false);
        }}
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
        eyebrow={`${a.crumbAdmin} / ${headLabel}`}
        title={headTitle ?? headLabel}
        sub={headSub ?? headTip}
        aside={
          <>
            {headAside}
            {/* 2026-12-09：无权限用户（staffpanel 403）拿不到等级与职务，身份
                药丸两个标签都是空——此前渲染成空心蓝胶囊，现在整颗不渲染。 */}
            {(classLabel || ROLE_LABEL[role]) && (
              <span
                className="shrink-0 rounded-full bg-sky-soft px-3 py-1 text-xs
                  font-bold text-sky"
                title={
                  ROLE_LABEL[role]
                    ? a.roleTitle.replace("{role}", ROLE_LABEL[role]!)
                    : undefined
                }
              >
                {classLabel ? `${classId} ${classLabel}` : ROLE_LABEL[role]}
              </span>
            )}
            <button
              onClick={() => setNavOpen(!navOpen)}
              aria-expanded={navOpen}
              className="min-h-11 shrink-0 rounded-[var(--r-md)] border
                border-line px-3 text-sm font-bold lg:hidden"
            >
              {a.navToggle}
            </button>
          </>
        }
      />

      <div className="flex flex-col gap-4 lg:flex-row">
        <nav
          aria-label={a.navAriaLabel}
          className="hidden w-[250px] shrink-0 lg:block lg:sticky
            lg:top-[84px] lg:max-h-[calc(100vh-108px)] lg:self-start
            lg:overflow-y-auto lg:pr-1"
        >
          {/* 侧栏白卡片（样图 § ucp-side）：标题 + 全局搜索 + 分组导航 */}
          <div
            className="rounded-[var(--r-md)] border border-line
              bg-[var(--surface-card)] p-2 shadow-[var(--shadow-card)]"
          >
            <p className="px-2 py-1 text-xs font-bold text-ink">{a.navTitle}</p>
            {navBody}
          </div>
        </nav>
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
            <div className="lg:hidden">{navBody}</div>
          </Modal>
        )}
        {/* M1 裸表兜底：管理面板内容区的裸 <table> 在 <lg 直接撑破容器。
            CSS 侧（pages.css .admin-panel-content table）统一转块级横滚，
            组件文件零改动即可救活 39+ 张表；显式包裹的表格不受影响。 */}
        <div className="admin-panel-content min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
