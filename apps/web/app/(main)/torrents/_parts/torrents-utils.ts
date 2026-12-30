/**
 * 种子列表页工具（从 app/(main)/torrents/page.tsx 按域拆出）：
 * loadPublic 匿名公开抓取、toggleSort 表头排序切换、withParam 增量改参。
 * 类型 SectionDictRow / SectionKindMeta / TorrentsSP 一并承载。
 */

import { api } from "@/lib/api-client";

export interface SectionDictRow {
  id: number;
  kind: string;
  name: string;
  sort: number;
}
export interface SectionKindMeta {
  kind: string;
  label: string;
  sort: number;
}

/** 归一化后的种子页查询参数（重复参数合并为逗号串） */
export type TorrentsSP = Record<string, string | undefined>;

/** me/list-prefs 响应体（0316 偏好 + 2026-11-14 救活 browsecat 下发） */
export interface ListPrefs {
  view?: string;
  per_page?: number;
  hidden_cols?: string[];
  /** NP 惯例「默认分类」：URL 未给 category_id 时的初始筛选 */
  browsecat?: string;
}

/** 默认分类初值解析用的 site-profile 切片（只要 categories.id） */
export interface CatIds {
  categories?: { id: number }[];
}

/** 匿名公开接口统一抓取（api.get 自带 SSR 内网直连 API_SERVER_URL；失败时隐藏对应筛选区）。
 *  revalidate（加速批六期 2026-11-27）：仅限**真匿名口**（handler 无 auth、
 *  响应与调用者无关）——Next data cache 键不含 Authorization 头，带鉴权
 *  语义的口传值会串数据（menu-items 按 min_class 过滤即此类，明令禁用）。
 *  仅服务端 RSC 生效：60s 窗口内同 URL 渲染直接复用缓存，省掉内网一跳。
 *  API 侧另有 Redis 层（五期）+ 世代失效，双层陈旧窗上限 60s。 */
export async function loadPublic<T>(
  path: string,
  revalidate?: number,
): Promise<T | null> {
  try {
    return await api.get<T>(path, revalidate);
  } catch {
    return null;
  }
}

/** 表头排序切换：当前列降序 → 升序（_asc）→ 取消；其他列 → 降序 */
export function toggleSort(
  cur: string | undefined,
  key: string,
): string | undefined {
  if (cur === key) return `${key}_asc`;
  if (cur === `${key}_asc`) return undefined;
  return key;
}

/** 分类筛选初值（2026-11-14 救活 browsecat）：URL 未显式给 category_id
 *  时按用户偏好（me/list-prefs.browsecat，NP 惯例「默认分类」）初始化。
 *  存量过滤到现分类集——分类随站型/后台可变，失效 id 若下发，后端
 *  ANY 空命中会让列表全空（parse_category_ids 不做存在性校验）。
 *  返回 undefined = 不筛选。 */
export function resolveCatFilter(
  urlCat: string | undefined,
  pref: string | undefined | null,
  siteCatIds: number[],
): string | undefined {
  if (urlCat) return urlCat;
  if (!pref) return undefined;
  const valid = new Set(siteCatIds);
  const ids = pref
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => valid.has(n));
  return ids.length > 0 ? ids.join(",") : undefined;
}

// ===== 列表形态（方案阶段二：三视图 + 每页条数可选） =====
// 只影响呈现与单页数量，都不算「筛选条件」，故不进 chips。
// 编排轴（是否按作品聚合）走 group=1，与下面的展示形态正交：
// 不聚合 × 列表/卡片/海报墙 与 聚合 × 列表/卡片/海报墙 共 6 种组合。

export type TorrentView = "table" | "card" | "poster";

export const TORRENT_VIEWS: readonly TorrentView[] = [
  "table",
  "card",
  "poster",
];

/** 归一化视图参数（未知值/缺省 → table，与旧行为一致） */
export function parseView(v: string | undefined): TorrentView {
  return (TORRENT_VIEWS as readonly string[]).includes(v ?? "")
    ? (v as TorrentView)
    : "table";
}

/** 每页条数白名单（与服务端 MAX_LIMIT=100 对齐） */
export const PAGE_SIZES = [20, 50, 100] as const;

export function parsePageSize(v: string | undefined): number {
  const n = Number(v);
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : 20;
}

/**
 * 从「逗号串」多选参数里移除单个值（保留其余已选值）；移除后为空则删掉整个参数。
 * 修复：多选筛选此前每个维度只生成一个 chip，移除即整组清空（选 3 个分类点一下全没了）。
 */
export function withoutValue(
  sp: Record<string, string | undefined>,
  key: string,
  value: string,
): string {
  const kept = (sp[key] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "" && s !== value);
  return withParam(
    withoutCursor(sp),
    key,
    kept.length ? kept.join(",") : undefined,
  );
}

/** 在现有参数上增量修改，保留其余筛选（修复翻页丢参数） */
export function withParam(
  sp: Record<string, string | undefined>,
  key: string,
  value: string | undefined,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v !== undefined && v !== "" && k !== key) qs.set(k, v);
  }
  if (value !== undefined && value !== "") qs.set(key, value);
  const s = qs.toString();
  return s ? `/torrents?${s}` : "/torrents";
}

/** 改筛选/排序 = 换数据集：旧游标绑定旧排序键与旧结果集，必须丢弃。
 *  分页链接仍直接用 withParam，不能走这里。 */
export function withoutCursor(sp: TorrentsSP): TorrentsSP {
  const next = { ...sp };
  delete next.cursor;
  delete next.dir;
  delete next.p;
  return next;
}

/** 导航参数白名单：只带这些落地 /torrents 不算「带筛选意图」。
 *  category_id/official 是资源库下拉的导航频道；grade_id/sec_* 是教育
 *  四级导航的年级/科目维度（0473；sec_ 前缀整体豁免——教育科目走
 *  sec_subject，站型自建维度同链路；2026-11-09 站长报教育子菜单落地
 *  弹高级筛选，同 2026-11-03 资源库病例）；search 是常驻搜索行，自有
 *  回显；其余是展示态/翻页游标，不是筛选条件。 */
const NAV_ONLY_KEYS = new Set([
  "category_id",
  "official",
  "grade_id",
  "search",
  "view",
  "limit",
  "cursor",
  "dir",
  "p",
  "sort",
  "group",
]);

/** sec_ 前缀（多维筛选参数）里有导航豁免权的维度 kind：教育科目的
 *  subject（参数名 sec_subject）。其余 sec_* 是高级面板「多维筛选」
 *  的站型自建维度，算真筛选。 */
const NAV_ONLY_SEC_KINDS = new Set(["subject"]);

/** 高级面板是否自动展开：有真实筛选 chip 且 URL 里存在导航白名单之外的
 *  筛选参数才展开。纯导航落地（资源-电影 → category_id+official；
 *  教育-初二数学 → category_id+grade_id+sec_subject）不弹面板；
 *  单独的免费快捷筛选不展开；组合促销、发布人等高级条件仍自动展开。
 *  adv=1（2026-11-27 懒面板）：用户点齿轮/summary 展开时客户端补的
 *  「取面板内容」信号——必须视为展开态，否则拿到内容又立即收起。 */
export function advAutoOpen(sp: TorrentsSP, nonSearchChips: number): boolean {
  if (sp.adv === "1") return true;
  if (nonSearchChips === 0) return false;
  return Object.entries(sp).some(
    ([k, v]) =>
      !(k === "promo" && v === "free") &&
      !NAV_ONLY_KEYS.has(k) &&
      !(k.startsWith("sec_") && NAV_ONLY_SEC_KINDS.has(k.slice(4))) &&
      v !== undefined &&
      v !== "",
  );
}

/** 海报墙左上分类角标的 id→名投影（2026-12-04 降噪改版）：
 *  从 site-profile 的 categories 一次投出，TorrentPosters 消费。 */
export function catNameMap(
  categories: { id: number; name: string }[] | undefined,
): Record<number, string> {
  return Object.fromEntries((categories ?? []).map((c) => [c.id, c.name]));
}
