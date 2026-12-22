/** 管理组信箱四视图的 URL 状态（IA v2.2，2026-12-22）。
 *
 *  为什么要有这个文件：此前四个页签（咨询工作台 / 系统告警 / 工单 / 私信）
 *  和两个子筛选（咨询的未答复|已答复、工单的五态）全是组件内 useState，
 *  地址栏不变——刷新回默认、分享出去的链接落不到同一处、浏览器后退直接
 *  离开页面。这里把「URL ⇄ 视图状态」的解析与生成各收成**一个纯函数**，
 *  组件不再各自读 searchParams（规则只有一处，可单测）。
 *
 *  参数口径（与后端 query 一一对应，不共用一个 status）：
 *    view=desk      & answered=0|1        缺省 desk / answered=0
 *    view=alerts    & answered=0|1|all    缺省 answered=0（只看待处理）
 *    view=ticket    & status=0..3|all     缺省 all（五态 chip 的「全部」）
 *    view=pm        （无子参数）
 *  非法值各自回退自己的缺省；未知 view 回退 desk；缺省值不写进 URL。 */

export type StaffBoxView = "desk" | "alerts" | "ticket" | "pm";

/** 告警分类 chips 的固定顺序与 i18n 键（0577 alert_category）。
 *  `other` 永远排最后：它是「有未登记 subject」的信号，不该混在中间。 */
export const ALERT_CATS = [
  "cheat",
  "traffic",
  "infra",
  "torrent",
  "security",
  "other",
] as const;
export type AlertCat = (typeof ALERT_CATS)[number];

export interface ViewState {
  view: StaffBoxView;
  /** desk / alerts 子筛选；ticket 不用 */
  answered: "0" | "1" | "all";
  /** ticket 四态；"" = 全部 */
  ticketStatus: "" | "0" | "1" | "2" | "3";
  /** 告警分类（只 alerts 认）；"" = 全部 */
  cat: AlertCat | "";
}

export const DEFAULT_STATE: ViewState = {
  view: "desk",
  answered: "0",
  ticketStatus: "",
  cat: "",
};

const VIEWS: readonly StaffBoxView[] = ["desk", "alerts", "ticket", "pm"];

/** 把地址栏 search 解析成视图状态。非法值回退各自缺省。 */
export function parseViewState(search: string): ViewState {
  const q = new URLSearchParams(search);
  const rawView = q.get("view");
  const view = (VIEWS as readonly string[]).includes(rawView ?? "")
    ? (rawView as StaffBoxView)
    : "desk";

  const rawA = q.get("answered");
  // answered 只属于 desk / alerts（ticket 用 status，pm 无子参数）
  let answered: ViewState["answered"] = "0";
  if (view === "desk" || view === "alerts") {
    if (rawA === "0" || rawA === "1") answered = rawA;
    else if (rawA === "all" && view === "alerts") answered = "all";
  }

  const rawS = q.get("status");
  const ticketStatus = (
    view === "ticket" && ["0", "1", "2", "3"].includes(rawS ?? "")
      ? rawS
      : ""
  ) as ViewState["ticketStatus"];

  const rawC = q.get("cat");
  const cat = (
    view === "alerts" && (ALERT_CATS as readonly string[]).includes(rawC ?? "")
      ? rawC
      : ""
  ) as ViewState["cat"];

  return { view, answered, ticketStatus, cat };
}

/** 由视图状态生成 href：缺省值不写进 URL（缺省页保持干净地址）。 */
export function buildViewHref(s: ViewState): string {
  const p = new URLSearchParams();
  if (s.view !== DEFAULT_STATE.view) p.set("view", s.view);
  if (s.view === "desk" || s.view === "alerts") {
    if (s.answered !== "0") p.set("answered", s.answered);
  }
  if (s.view === "ticket" && s.ticketStatus !== "") {
    p.set("status", s.ticketStatus);
  }
  if (s.view === "alerts" && s.cat !== "") p.set("cat", s.cat);
  const qs = p.toString();
  return "/staffbox" + (qs ? `?${qs}` : "");
}

/** 挂载时读一次地址栏（SSR 无 window，首帧按缺省渲染）。 */
export function readLocationSearch(): string {
  if (typeof window === "undefined") return "";
  return window.location.search;
}

/** 把新状态写回地址栏（replaceState：不产生历史条目，与 useGameTab 同口径）。 */
export function writeViewState(s: ViewState): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const target = new URL(buildViewHref(s), url.origin);
  // 保留与本视图无关的其它 query（例如来源 utm / 高亮 id），不整串覆盖
  for (const k of [...target.searchParams.keys()]) {
    url.searchParams.set(k, target.searchParams.get(k) ?? "");
  }
  for (const k of ["view", "answered", "status", "cat"]) {
    if (!target.searchParams.has(k)) url.searchParams.delete(k);
  }
  const qs = url.searchParams.toString();
  window.history.replaceState(
    window.history.state,
    "",
    url.pathname + (qs ? `?${qs}` : ""),
  );
}

/** 解析 `X-Facets: cheat:109,infra:57` → {cheat:109, infra:57}。
 *  坏段跳过、不抛：头是服务端拼的，前端不该因为它坏掉整页。 */
export function parseFacets(
  h: string | null | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!h) return out;
  for (const kv of h.split(",")) {
    const i = kv.lastIndexOf(":");
    if (i <= 0) continue;
    const k = kv.slice(0, i).trim();
    const n = Number(kv.slice(i + 1));
    if (k && Number.isFinite(n)) out[k] = n;
  }
  return out;
}
