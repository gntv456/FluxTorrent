export interface RecentView {
  id: number;
  name: string;
  at: number;
}

const LEGACY_KEY = "flux-recent-views";
const MAX = 8;

type MemberId = number | null | undefined;

export function recentViewsKey(userId: MemberId): string | null {
  if (userId == null || !Number.isSafeInteger(userId) || userId <= 0) {
    return null;
  }
  return `${LEGACY_KEY}:${userId}`;
}

/** 标题可能包含仅本人或职员可见的资源。旧记录没有归属，不能交给接班账号。 */
export function readRecentViews(userId: MemberId): RecentView[] {
  const key = recentViewsKey(userId);
  if (!key || typeof window === "undefined") return [];
  try {
    localStorage.removeItem(LEGACY_KEY);
    const raw = localStorage.getItem(key);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(
        (x): x is RecentView =>
          !!x &&
          Number.isSafeInteger(x.id) && x.id > 0 &&
          typeof x.name === "string" &&
          Number.isFinite(x.at),
      )
      .slice(0, MAX);
  } catch {
    return [];
  }
}

export function pushRecentView(
  userId: MemberId,
  id: number,
  name: string,
): void {
  const key = recentViewsKey(userId);
  if (!key || typeof window === "undefined") return;
  if (!Number.isSafeInteger(id) || id <= 0) return;
  try {
    const next = [
      { id, name: name.slice(0, 120), at: Date.now() },
      ...readRecentViews(userId).filter((v) => v.id !== id),
    ].slice(0, MAX);
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* 隐私模式：不记忆，不影响浏览 */
  }
}

export function clearRecentViews(userId: MemberId): void {
  const key = recentViewsKey(userId);
  if (!key || typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    /* 同上 */
  }
}
