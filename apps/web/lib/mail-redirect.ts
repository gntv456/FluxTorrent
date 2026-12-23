/**
 * 旧信箱路由 → /mail 的转发映射（2026-12-23 信箱重设计）。
 *
 * 四个旧入口（/messages、/notifications、/staffbox、/contactstaff）的查询
 * 串各有各的方言，这里收成一份纯函数——转发页只调它，单测钉住每条映射。
 */

/** 纯函数：旧路径 + 旧查询串 → /mail 的目标视图 / 选中行 / 搜索词 */
export function legacyMailTarget(
  path: string,
  q: Record<string, string | string[] | undefined>,
): { v: string; id?: number; search?: string } {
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
    // 旧页签：alerts → 系统告警；desk/pm → 用户来信；会员会被旧页弹到
    // /contactstaff，新页按身份渲染，不再需要那次跳转
    const view = s("view");
    return {
      v: view === "alerts" ? "alerts" : "inbox",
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
  return `/mail?${p.toString()}`;
}
