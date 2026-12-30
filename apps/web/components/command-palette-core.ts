/**
 * 导航命令面板的纯函数层（2026-12-12）：扁平化 / 去重 / 关键词匹配。
 *
 * 从 command-palette.tsx 拆出——组件本体只留渲染与键盘接线，便于单测
 * 与守 line_limit 的 300 行门。无 React 依赖。
 */

export type PaletteItem = {
  /** 目标路径（含查询串也可） */
  href: string;
  /** 显示名（一级/子级菜单文案） */
  label: string;
  /** 所属分组显示名（用于结果右侧提示，如「资源库 · 电影」） */
  hint?: string;
  /** 额外检索词（拼音/英文/别名，父组件按 i18n 注入） */
  keywords?: string;
  /** 细分类、年级等仅在检索时出现，避免挤走常用操作。 */
  searchOnly?: boolean;
};

export type PaletteSection = {
  group: string;
  items: PaletteItem[];
};

/** 扁平 + 去重后的可检索条目 */
export type PaletteRow = PaletteItem & { section: string };

/** 最多渲染的条目数（全量导航约 60 条，超出部分靠输入收窄） */
export const MAX_ROWS = 60;

function norm(s: string): string {
  return s.toLowerCase().trim();
}

/**
 * 分组导航 → 去重后的扁平列表（同 href 只留第一条，保留分组名）。
 * 输入每次渲染都是新数组，调用方须 useMemo。
 */
export function flattenSections(sections: PaletteSection[]): PaletteRow[] {
  const seen = new Set<string>();
  const out: PaletteRow[] = [];
  for (const sec of sections) {
    for (const it of sec.items) {
      if (!it.href || seen.has(it.href)) continue;
      seen.add(it.href);
      out.push({ ...it, section: sec.group });
    }
  }
  return out;
}

/**
 * 条目是否命中查询：大小写不敏感子串匹配，空格分词后每段都要命中
 * label / href / keywords / hint 任一处（多词 AND）。
 */
export function matchesQuery(row: PaletteRow, needle: string): boolean {
  if (!needle) return true;
  const hay = norm(
    `${row.label} ${row.href} ${row.keywords ?? ""} ` +
      `${row.hint ?? ""} ${row.section}`,
  );
  return needle.split(/\s+/).filter(Boolean).every((tok) => hay.includes(tok));
}

/** 先比较可见名称和路径，最后才让别名与 URL 参与排序。
 * 同档稳定保留菜单顺序，例如「电影」默认全量，其次普通资源、官种。 */
export function searchPalette(rows: PaletteRow[], query: string): PaletteRow[] {
  const q = norm(query);
  if (!q) return rows.filter((r) => !r.searchOnly).slice(0, MAX_ROWS);
  const terms = q.split(/\s+/);
  const rank = (r: PaletteRow) => {
    const name = norm(r.label);
    if (name === q) return 0;
    if (name.includes(q)) return 1;
    const path = norm(`${name} ${r.hint ?? ""}`);
    if (terms.every((s) => path.includes(s))) return 2;
    return 3;
  };
  return rows.filter((r) => matchesQuery(r, q))
    .sort((a, b) => rank(a) - rank(b)).slice(0, MAX_ROWS);
}
