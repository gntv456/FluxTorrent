/**
 * 旧信箱路由 → /mail 的转发映射（2026-12-23 信箱重设计）。
 *
 * 四个旧入口（/messages、/notifications、/staffbox、/contactstaff）的查询
 * 串各有各的方言，这里收成一份纯函数——转发页只调它，单测钉住每条映射。
 */

import { ALERT_CATS } from "@/lib/staffbox-view";

export interface LegacyMailTarget {
  v: string;
  id?: number;
  search?: string;
  f?: "2" | "3";
  /** 旧 alerts 的归档/全部状态筛选（0 待处理是缺省，不写进 URL） */
  state?: "1" | "all";
  /** 旧 alerts 的告警分类（只透传合法类名） */
  cat?: string;
}

/** 纯函数：旧路径 + 旧查询串 → /mail 的视图 / 选中行 / 子筛选 / 降级标记 */
export function legacyMailTarget(
  path: string,
  q: Record<string, string | string[] | undefined>,
): LegacyMailTarget {
  const s = (k: string) => {
    const v = q[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const id = Number(s("id"));
  const hasId = Number.isFinite(id) && id > 0;
  if (path === "/messages") {
    // ?box=sent 是发件箱；?unread=true / ?box=<n> 没有对应视图，落私信
    return { v: s("box") === "sent" ? "sent" : "pm", ...(hasId ? { id } : {}) };
  }
  if (path === "/notifications") {
    return { v: "notices" };
  }
  if (path === "/staffbox") {
    // 旧页签：alerts → 系统告警（状态/分类筛选原样带入新页）；
    // pm → 管理组回信会话；desk/ticket → 用户来信并迁移 status 2/3。
    const view = s("view");
    let v = "inbox";
    let f: "2" | "3" | undefined;
    let state: "1" | "all" | undefined;
    let cat: string | undefined;
    if (view === "alerts") {
      v = "alerts";
      const answered = s("answered") || s("state") || "";
      if (answered === "1" || answered === "all") state = answered;
      const rawCat = (s("cat") ?? "").trim();
      if ((ALERT_CATS as readonly string[]).includes(rawCat)) {
        cat = rawCat;
      }
    } else if (view === "pm") {
      v = "replies";
    } else if (view === "desk" || view === "ticket") {
      const status = s("status");
      if (status === "2" || status === "3") f = status;
    }
    return {
      v,
      ...(f ? { f } : {}),
      ...(state ? { state } : {}),
      ...(cat ? { cat } : {}),
      ...(hasId ? { id } : {}),
    };
  }
  // /contactstaff：会员的「写信 + 我的工单」
  return { v: "tickets", ...(hasId ? { id } : {}) };
}

/** 转发目标 href（查询串只带非空项） */
export function legacyMailHref(
  path: string,
  q: Record<string, string | string[] | undefined>,
): string {
  const t = legacyMailTarget(path, q);
  const p = new URLSearchParams({ v: t.v });
  if (t.id !== undefined) p.set("id", String(t.id));
  if (t.search) p.set("q", t.search);
  if (t.f) p.set("f", t.f);
  if (t.state) p.set("state", t.state);
  if (t.cat) p.set("cat", t.cat);
  return `/mail?${p.toString()}`;
}

/** 举报的合法对象类型（与后端 reports_http.rs 的 allowed、前端
 *  mail-report.tsx 的 REPORT_TYPES 三处同一份；改一处同步另两处） */
export const REPORT_TYPES = ["torrent", "comment", "user", "subtitle", "forum"];

/**
 * 信箱「举报」弹窗的地址（IA v2.6，2026-12-23）：举报的提交是写给管理组
 * 的一句话，从独立页 /reports 收进信箱。`id` 是对象 id（种子 / 用户 /
 * 评论…），预填进弹窗，用户不用手填数字。
 *
 * ⚠ 不复用 `?id=`：在 /mail 里它是「选中行」。
 */
export function reportComposeHref(
  type: string | null | undefined,
  id: string | number | null | undefined,
): string {
  const p = new URLSearchParams({ compose: "report" });
  const t = type && REPORT_TYPES.includes(type) ? type : "torrent";
  const rid = String(id ?? "");
  p.set("report", t);
  if (/^\d{1,18}$/.test(rid)) p.set("rid", rid);
  return `/mail?${p.toString()}`;
}

/** 旧 /reports 的目标：带 type/id 的深链 → 信箱举报弹窗（预填）；否则
 *  员工 → 工作台的举报页签（举报处理与它是同类：带状态的处置队列），
 *  会员 → 信箱举报弹窗（空表单）。 */
export function legacyReportsHref(
  q: Record<string, string | string[] | undefined>,
  isStaff: boolean,
): string {
  const s = (k: string) => {
    const v = q[k];
    return Array.isArray(v) ? v[0] : v;
  };
  if (s("type") || s("id")) return reportComposeHref(s("type"), s("id"));
  return isStaff ? "/cheaterbox?panel=reports" : reportComposeHref(null, null);
}
