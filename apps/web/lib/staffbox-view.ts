/** 管理组信箱三视图的 URL 状态（IA v2.3，2026-12-23）。
 *
 *  为什么要有这个文件：此前页签与子筛选全是组件内 useState，地址栏
 *  不变——刷新回默认、分享出去的链接落不到同一处、浏览器后退直接离开
 *  页面。这里把「URL ⇄ 视图状态」的解析与生成各收成**一个纯函数**，
 *  组件不再各自读 searchParams（规则只有一处，可单测）。
 *
 *  IA v2.3 合并页签：「咨询工作台」与「工单」是同一批行（permission IS
 *  NULL）的两个页签——一个只能答复、一个只能改状态/指派，staff 要处理
 *  一封信得切两次。合并为「用户来信」(desk) 一个页签：答复 + 状态 +
 *  优先级 + 指派都在同一行。旧链接 `?view=ticket` 不死：解析时落 desk，
 *  子筛选按 status 映射（见 mapTicketStatus）。
 *
 *  参数口径（与后端 query 一一对应，不共用一个 status）：
 *    view=desk   & status=open|2|3   缺省 desk / status=open（待答复）
 *    view=alerts & answered=0|1|all  缺省 answered=0（只看待处理）
 *    view=alerts & cat=…             告警分类
 *    view=pm     （无子参数）
 *  非法值各自回退自己的缺省；未知 view 回退 desk；缺省值不写进 URL。 */

export type StaffBoxView = "desk" | "alerts" | "pm";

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

/** 用户来信子筛选：open=待答复（新+处理中两态合集，后端 open=1）；
 *  2=待确认；3=已关闭。与用户侧「我的工单」的状态词一一对应。 */
export type DeskFilter = "open" | "2" | "3";
export const DESK_FILTERS: readonly DeskFilter[] = ["open", "2", "3"];

export interface ViewState {
  view: StaffBoxView;
  /** desk 子筛选 */
  deskFilter: DeskFilter;
  /** alerts 子筛选；其它视图恒 "0" */
  answered: "0" | "1" | "all";
  /** 告警分类（只 alerts 认）；"" = 全部 */
  cat: AlertCat | "";
}

export const DEFAULT_STATE: ViewState = {
  view: "desk",
  deskFilter: "open",
  answered: "0",
  cat: "",
};

const VIEWS: readonly StaffBoxView[] = ["desk", "alerts", "pm"];

/** 旧工单页签的 status（0..3 | "" 全部）→ 合并后的子筛选。
 *  0/1 → 待答复；2 → 待确认；3 → 已关闭；「全部」没有对应视图，
 *  落缺省「待答复」（最有待办语义）。 */
export function mapTicketStatus(raw: string | null): DeskFilter {
  if (raw === "2" || raw === "3") return raw;
  return "open";
}

/** 把地址栏 search 解析成视图状态。非法值回退各自缺省。 */
export function parseViewState(search: string): ViewState {
  const q = new URLSearchParams(search);
  const rawView = q.get("view");
  let view = (VIEWS as readonly string[]).includes(rawView ?? "")
    ? (rawView as StaffBoxView)
    : "desk";

  // answered 只属于 alerts（desk 用 status，pm 无子参数）
  let answered: ViewState["answered"] = "0";
  let cat: ViewState["cat"] = "";
  let deskFilter: DeskFilter = "open";

  if (rawView === "ticket") {
    // 兼容旧链接：工单页签已并入用户来信
    view = "desk";
    deskFilter = mapTicketStatus(q.get("status"));
  } else if (view === "desk") {
    const s = q.get("status");
    deskFilter = (DESK_FILTERS as readonly string[]).includes(s ?? "")
      ? (s as DeskFilter)
      : "open";
  } else if (view === "alerts") {
    const rawA = q.get("answered");
    if (rawA === "1") answered = "1";
    else if (rawA === "all") answered = "all";
    const rawC = q.get("cat");
    cat = (
      (ALERT_CATS as readonly string[]).includes(rawC ?? "")
        ? rawC
        : ""
    ) as ViewState["cat"];
  }

  return { view, deskFilter, answered, cat };
}

/** 由视图状态生成 href：缺省值不写进 URL（缺省页保持干净地址）。 */
export function buildViewHref(s: ViewState): string {
  const p = new URLSearchParams();
  if (s.view !== DEFAULT_STATE.view) p.set("view", s.view);
  if (s.view === "desk" && s.deskFilter !== "open") {
    p.set("status", s.deskFilter);
  }
  if (s.view === "alerts") {
    if (s.answered !== "0") p.set("answered", s.answered);
    if (s.cat !== "") p.set("cat", s.cat);
  }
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
