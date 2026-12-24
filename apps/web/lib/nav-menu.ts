import type { getMenuItems } from "@/lib/data";
import {
  EDUCATION_PATH, educationScope, eduPrimary, type EducationCat,
} from "./nav-edu";
import { preservePrimary } from "./nav-preserve";
import { defaultGroups } from "./nav-groups";

/** 导航配置单源（M2）：桌面 MainMenu / 移动抽屉 / 底 Tab 共用同一份构建
 *  逻辑，杜绝命名漂移。自定义菜单（topbar）生效时一级/分组同样以这里为准。 */

export type NavItem = {
  href: string;
  label: string;
  /** 教育资源一级项标记（0473）：侧栏「浏览学段」按标记取项，
   *  不能按首个带 sub 的一级项猜——资源库同样带 sub 且排在前面。 */
  edu?: boolean;
  /** 一级下拉（2026-10-31 资源库）：两级结构 [{label, href, items}]——
   *  items 为三级叶子。目前仅资源库用（全部/资源/官种 × 站型分类）。 */
  sub?: { label: string; href: string; items: NavItem[] }[];
  /** 第四级（0473 教育资源）：年级叶子的科目直达（MainMenu 行内
   *  科目 chips / 图鉴侧栏折叠子树各自消费） */
  children?: NavItem[];
};
export type NavGroup = { group: string; items: NavItem[] };
export type MenuItem = Awaited<ReturnType<typeof getMenuItems>>[number];

/** 顶级分类（无 parent 的）：资源库下拉三级叶子源，上限防长尾站型撑爆。
 *  14 = 内置最大包（综合站 13 类，0455 加短剧/有声书/教育资源）+ 1 余量：
 *  内置分类被自己上限截掉只能去列表页筛，是产品缺角不是降级设计。
 *  由 scripts/pt_audit_m_cat_key_audit.py 的 M5 判据钉住（超上限即红），别靠人记。 */
export type LibraryCat = { id: number; name: string; icon_key?: string };
export const LIB_CAT_CAP = 14;

/** 资源库下拉：二级=全部/资源/官种，三级=全部 + 站型顶级分类。
 *  与列表 API 的 official 三态谓词一一对应。 */
export function librarySub(
  nav: Record<string, string>,
  cats: LibraryCat[],
): NonNullable<NavItem["sub"]> {
  const all = cats.filter((c) => c.name);
  const top = all.slice(0, LIB_CAT_CAP);
  /* extra 是查询串（official=1 这种）——叶子首项必须自带 ?（无 category_id
     兜底，缺问号整段算路径必 404，2026-11-01 站长报）。超上限分类不能只
     是「看不见」：merge 站点历史分类几十条，cap 后导航无入口=「综合站还
     缺三类」，补「更多分类…」落回列表页全量筛选。 */
  const overflow =
    all.length > LIB_CAT_CAP
      ? [{ href: "/torrents", label: nav.moreCats ?? "" }]
      : [];
  const leaf = (extra: string) => [
    { href: extra ? `/torrents?${extra}` : "/torrents", label: nav.libAll },
    ...top.map((c) => ({
      href: extra
        ? `/torrents?category_id=${c.id}&${extra}`
        : `/torrents?category_id=${c.id}`,
      label: c.name,
    })),
    ...overflow.map((o) => ({
      href: extra ? `/torrents?${extra}` : o.href,
      label: o.label,
    })),
  ];
  return [
    { label: nav.libAll, href: "/torrents", items: leaf("") },
    {
      label: nav.libRes,
      href: "/torrents?official=0",
      items: leaf("official=0"),
    },
    {
      label: nav.official,
      href: "/torrents?official=1",
      items: leaf("official=1"),
    },
  ];
}

/** 模块开关视图（U1 §6.2）：缺键视为开（T3 缺省=现状） */
export type ModuleGate = (key: string) => boolean;

/** 维度开关视图（0330）：条目依赖某个 section 维度是否存在时用。
 *  例：出品方页只在站型挂了 `network` 维度（纪录片站）才有意义——
 *  在音乐站给一个空页面是「假成熟」，宁可整条不显示。 */
export type DimGate = (kind: string) => boolean;

export type NavConfigInput = {
  /** dict.nav / dict.tabbar（调用方从 getDict 取） */
  nav: Record<string, string>;
  tabbar: Record<string, string>;
  /** {magic} 占位符替换后的站点货币名上下文：nav.spark 等模板需要 */
  currency: string;
  modules: ModuleGate;
  /** 维度开关（可选）：缺省视为全闭，避免调用方漏传时凭空多出条目 */
  dims?: DimGate;
  customItems: MenuItem[];
  /** 顶级分类（可选，2026-10-31 资源库下拉）：传了才给资源库挂子菜单 */
  libraryCats?: LibraryCat[];
  siteType?: string;
  educationCats?: EducationCat[];
  educationGrades?: { id: number; name: string }[];
  educationSubjects?: { id: number; name: string }[];
  /** dict.uxOpt（C1）：funHub 作分组标题；缺省回落 nav.fun，兼容既有调用方 */
  uxOpt?: Record<string, string>;
};

/** 自定义菜单归一：一级项 + 分组（带子项的一级项其子项收独立分组，
 *  nexusphp-menu 生产口径；空 = 开关关闭/未配置 → 调用方回退默认） */
export function customNav(items: MenuItem[]): {
  active: boolean;
  primary: NavItem[];
  groups: NavGroup[];
} {
  const tops = items.filter((m) => m.parent_id === 0);
  const active = tops.length > 0;
  const primary = active
    ? tops.map((m) => ({ href: m.url, label: m.label }))
    : [];
  const groups = active
    ? tops
        .filter((m) => items.some((c) => c.parent_id === m.id))
        .map((m) => ({
          group: m.label,
          items: items
            .filter((c) => c.parent_id === m.id)
            .map((c) => ({ href: c.url, label: c.label })),
        }))
    : [];
  return { active, primary, groups };
}

/** 默认导航（customNav 不生效时的全站口径）。分组：资源发现/字幕与保种/
 *  我的魔力/我的成长/娱乐屋/我的事务/帮助与支持；条目按 module 开关过滤。
 *  IA-1（W-30）发现组拆两组；2026-11-16 定稿一级；2026-12-21 IA 收口：
 *  签到升一级，原「更多」按任务拆成我的事务 + 帮助与支持（7 组 36 条）。
 *  2026-12-22 IA 优化：资源发现补 /collections、帮助与支持补 /help（38 条）。 */
export function defaultNav({
  nav,
  tabbar,
  currency,
  modules,
  dims,
  libraryCats,
  siteType,
  educationCats,
  educationGrades = [],
  educationSubjects = [],
  uxOpt,
}: NavConfigInput): {
  primary: NavItem[];
  groups: NavGroup[];
} {
  // 模块开关开时返回单条导航项，否则空数组
  const g = (on: boolean, item: NavItem) => (on ? [item] : []);
  const edu = educationScope(educationCats ?? libraryCats ?? [], siteType);
  const primary: NavItem[] = [
    { href: "/", label: nav.home },
    ...(modules("forums") ? [{ href: "/forums", label: nav.forums }] : []),
    {
      href: "/torrents",
      label: nav.library,
      ...(libraryCats?.length
        ? { sub: librarySub(nav, libraryCats) }
        : {}),
    },
    ...(edu.roots.length
      ? [eduPrimary({
          labels: nav,
          stages: edu.stages,
          grades: educationGrades,
          subjects: educationSubjects,
        })]
      : []),
    // 保种区一级直挂（2026-11-16 站长定稿）：一级挂下拉两子菜单——
    // 保种区（温带种免费区）与拯救区（死种复活随迁，组里不再重复）
    ...(modules("preserve")
      ? [preservePrimary(nav, modules("resurrections"))]
      : []),
    // IA 收口（2026-12-21）：签到升一级——唯一日活动作，此前埋在「更多」
    ...g(modules("attendance"), { href: "/checkin", label: nav.checkin }),
    { href: "/upload", label: nav.upload },
  ];
  const groups = defaultGroups({
    nav, tabbar, currency, modules, dims, uxOpt,
  });
  return { primary, groups };
}

/** 统一入口：自定义菜单优先，回退默认。Header / NavDrawer / 校验脚本共用。 */
export function buildNav(input: NavConfigInput): {
  primary: NavItem[];
  groups: NavGroup[];
} {
  const custom = customNav(input.customItems);
  if (custom.active) {
    const { roots } = educationScope(
      input.educationCats ?? input.libraryCats ?? [], input.siteType,
    );
    const legacy = roots.find((c) =>
      c.key === "general_edu" || (c.id === 13 && c.icon_key === "edu"),
    );
    const oldHref = legacy && `/torrents?category_id=${legacy.id}`;
    // 兼容曾复制默认教育入口的自定义主菜单。其他自定义目标原样保留。
    const primary = custom.primary.map((item) => item.href === oldHref
      ? { ...item, href: EDUCATION_PATH }
      : item);
    return { primary, groups: custom.groups };
  }
  return defaultNav(input);
}
