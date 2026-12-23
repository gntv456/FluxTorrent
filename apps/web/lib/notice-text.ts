/**
 * 系统通知的「标题/正文」取词（0288 / P1-9）。
 *
 * 系统通知带 `kind` 时按键现取译文 + 插值（切语言翻得动）；命中不到键
 * （老消息、未知 kind）就回落后端存的成品文本。
 * 从 components/message-center-notice.ts 迁来（旧消息中心随信箱重设计
 * 退役，这个函数仍被信箱列表 / 阅读窗格 / 卡片三处共用）。
 */

/** 通知行里取词需要的三个字段 */
export interface NoticeLike {
  subject: string;
  body: string;
  kind?: string | null;
  params?: Record<string, unknown> | null;
}

/** messages 字典里与通知取词相关的键（结构类型，不绑定整个字典） */
export interface NoticeDict {
  kindReviewApproved: string;
  bodyReviewApproved: string;
  kindReviewRejected: string;
  bodyReviewRejected: string;
  kindGroupNewVersion: string;
  bodyGroupNewVersion: string;
  kindNetworkNewRelease: string;
  bodyNetworkNewRelease: string;
  kindSubgroupNewRelease: string;
  bodySubgroupNewRelease: string;
}

export function noticeText(
  t: NoticeDict,
  m: NoticeLike,
  part: "s" | "b",
): string {
  const NOTICE: Record<string, { s: string; b: string }> = {
    review_approved: { s: t.kindReviewApproved, b: t.bodyReviewApproved },
    review_rejected: { s: t.kindReviewRejected, b: t.bodyReviewRejected },
    group_new_version: { s: t.kindGroupNewVersion, b: t.bodyGroupNewVersion },
    network_new_release: {
      s: t.kindNetworkNewRelease,
      b: t.bodyNetworkNewRelease,
    },
    subgroup_new_release: {
      s: t.kindSubgroupNewRelease,
      b: t.bodySubgroupNewRelease,
    },
  };
  const k = m.kind ? NOTICE[m.kind] : undefined;
  if (!k) return part === "s" ? m.subject : m.body;
  const p = (m.params ?? {}) as Record<string, unknown>;
  const fill = (_x: string, key: string) => String(p[key] ?? "");
  return k[part].replace(/\{(\w+)\}/g, fill);
}
