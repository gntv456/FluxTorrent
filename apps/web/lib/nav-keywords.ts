/**
 * 导航命令面板数据层（2026-12-12，承接 HHanClub 补充分析第 6 节）
 *
 * 两件事，都是纯函数、零文案：
 *  1. buildPaletteSections —— 把已构建的导航树（primary / groups）压成
 *     面板分组。此前内联在 layout.tsx，压扁逻辑留在服务端组件里既长行
 *     又难测；layout 现在只调一次。
 *  2. navKeywords —— ⌘K 面板默认只匹配 label + href，中/英/拼音混合检索
 *     命中差。这里按 href 前缀补一组别名，让「top / 排行 / 榜单」
 *     「checkin / 签到」都能命中同一条目。
 *
 * 别名文案**不写在本文件**：i18n_guard 不许 lib/ 新增中文字面量，而且
 * 别名本就该随语言走（日语用户搜的是「ランキング」而不是「排行」）。
 * 词条来自词典 `nav.alias`，格式见 parseAlias。
 *
 * 设计：**不改 NavItem 契约**（避免波及全站导航渲染），只按 href 前缀匹配。
 * 长前缀优先，避免 /top 抢走 /torrents 之类的误配。
 */

import type { NavGroup, NavItem } from "@/lib/nav-menu";
import type {
  PaletteItem,
  PaletteSection,
} from "@/components/command-palette-core";

/** 一条别名：`[路径前缀, 别名串]` */
export type AliasEntry = [prefix: string, words: string];

/**
 * 别名表序列化格式：`路径=别名串` 用 `;` 分隔，别名串内部空格分词。
 * 例："/top=rank top 排行 榜单;/checkin=checkin 签到"
 * 用单个词典键承载整张表，免去几十个 i18n 键的四面同步。
 */
export function parseAlias(spec: string): AliasEntry[] {
  const out: AliasEntry[] = [];
  for (const part of spec.split(";")) {
    // 路径可带查询串（如 /mail?v=notices），最后一个等号才分隔别名。
    const eq = part.lastIndexOf("=");
    if (eq <= 0) continue;
    const prefix = part.slice(0, eq).trim();
    const words = part.slice(eq + 1).trim();
    if (prefix && words) out.push([prefix, words]);
  }
  return out;
}

/** 有序前缀（长优先）。空表返回的函数恒返回空串。 */
export function makeNavKeywords(spec: string): (href: string) => string {
  const table = parseAlias(spec);
  const prefixes = [...table].sort((a, b) => b[0].length - a[0].length);
  return (href: string): string => {
    for (const [p, words] of prefixes) {
      if (p === "/") {
        if (href === "/") return words;
        continue;
      }
      if (href === p || href.startsWith(p + "/") ||
          href.startsWith(p + (p.includes("?") ? "&" : "?"))) {
        return words;
      }
    }
    return "";
  };
}

/** 追加分组（2026-12-22）：⌘K 的「常用页面」——收录不在主导航树里的
 *  工具页（通知/个人中心/会员/规则/举报/API 文档等），同 href 已在前段
 *  出现时跳过（由面板 flattenSections 再全局去重）。 */
export type PaletteExtra = {
  group: string;
  items: PaletteItem[];
};

/**
 * 导航树 → 面板分组。一级菜单 + 二级 sub + 三级 children 全部纳入；
 * 每组保留分组显示名，子级带「父级 · 自身」提示。
 *
 * 首段（一级）同样展开 `sub`（IA 收口 2026-12-21）：此前只收一级项本身，
 * 保种区▾的「拯救区」、资源库▾的「官种」在 ⌘K 里不可达。规则：
 *  - sub.href 与所属一级 href 相同 → 不重复加入（保种区▾首项即自身）；
 *  - 同一 href 在同一个 section 内只保留一次（先到先得）。
 */
export function buildPaletteSections(
  primary: NavItem[],
  groups: NavGroup[],
  mainGroup: string,
  navKeywords: (href: string) => string,
  extra?: PaletteExtra,
): PaletteSection[] {
  // 只给实际分类、学段和科目匹配自己的名字与祖先路径。
  // 继承 /torrents 的别名会让搜「电影」时音乐、文学也一起命中。
  const descend = (nodes: NavItem[], trail: string[]): PaletteItem[] =>
    nodes.flatMap((node) => [
      { href: node.href, label: node.label, hint: trail.join(" · "),
        searchOnly: true },
      ...descend(node.children ?? [], [...trail, node.label]),
    ]);
  const main: PaletteSection = {
    group: mainGroup,
    items: primary.flatMap((it) => {
      const self = toItem(navKeywords)(it);
      const kids: PaletteItem[] = [];
      const seen = new Set<string>([it.href]);
      for (const s of it.sub ?? []) {
        if (!seen.has(s.href)) {
          seen.add(s.href);
          kids.push({ href: s.href, label: s.label, hint: it.label,
            keywords: navKeywords(s.href.split("?")[0] === it.href
              ? "" : s.href) });
        }
        // 「全部」与父项共用地址，仍须继续向下收录分类。
        kids.push(...descend(s.items ?? [], [it.label, s.label]));
      }
      return [self, ...kids, ...descend(it.children ?? [], [it.label])];
    }),
  };
  const rest = groups.map((g): PaletteSection => {
    const items = g.items.flatMap((it) => {
      const kids: PaletteItem[] = [];
      for (const s of it.sub ?? []) {
        kids.push({ ...toItem(navKeywords)(s), hint: it.label });
        for (const leaf of s.items ?? []) {
          kids.push({
            ...toItem(navKeywords)(leaf),
            hint: `${it.label} · ${s.label}`,
          });
        }
      }
      for (const c of it.children ?? []) {
        kids.push({ ...toItem(navKeywords)(c), hint: it.label });
      }
      return [toItem(navKeywords)(it), ...kids];
    });
    return { group: g.group, items };
  });
  const out = [main, ...rest];
  if (extra && extra.items.length) {
    const seen = new Set(
      out.flatMap((sec) => sec.items.map((it) => it.href)),
    );
    const items = extra.items
      .filter((it) => Boolean(it.href) && !seen.has(it.href))
      .map((it) => ({ ...toItem(navKeywords)(it), ...it }));
    if (items.length) out.push({ group: extra.group, items });
  }
  return out;
}

function toItem(navKeywords: (href: string) => string) {
  return (it: Pick<NavItem, "href" | "label">): PaletteItem => ({
    href: it.href,
    label: it.label,
    keywords: navKeywords(it.href),
  });
}
