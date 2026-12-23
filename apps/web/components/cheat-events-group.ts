/**
 * 作弊事件按用户聚合（2026-12-23）。
 *
 * 后端 `/admin/cheat-events` 一行 = 一个 (user, torrent) 事件；agent 是
 * `speed:{torrent_id}` 这种按种分键的形态，一个辅 385 颗种的用户会刷出
 * 385 行——信箱看着「人多」，其实 73% 的待办来自 2 个人。这里在渲染层
 * 折叠：默认一行一个用户（`yzmdc · reset ×15`），点开再看明细。
 */

import type { CheatEventRow } from "./cheat-events-table";

export interface UserGroup {
  user_id: number;
  username: string | null;
  /** 该用户在本页事件里的类型计数，如 `{ reset: 15, speed: 2 }` */
  kinds: Record<string, number>;
  /** 命中总次数（hits 求和） */
  hits: number;
  /** 最近命中时间（组内 max） */
  last_seen: string;
  events: CheatEventRow[];
}

/** agent → 类型短标签。与 cheat-events-table 的 kindLabel 同口径。 */
export function kindOf(agent: string): string {
  if (agent.startsWith("ghost:")) return "ghost";
  if (agent.startsWith("speed:")) return "speed";
  if (agent.startsWith("reset:")) return "reset";
  if (agent.startsWith("torrent:")) return "gap";
  if (agent === "login_ip_spread") return "ip";
  return agent.split(":")[0];
}

/** 按用户折叠。保持后端按 last_seen 倒序的顺序：最近命中的用户排最前。 */
export function groupByUser(rows: CheatEventRow[]): UserGroup[] {
  const map = new Map<number, UserGroup>();
  for (const r of rows) {
    const k = kindOf(r.agent);
    const g = map.get(r.user_id);
    if (g) {
      g.events.push(r);
      g.hits += r.hits;
      g.kinds[k] = (g.kinds[k] || 0) + 1;
      if (r.last_seen > g.last_seen) g.last_seen = r.last_seen;
    } else {
      map.set(r.user_id, {
        user_id: r.user_id,
        username: r.username,
        kinds: { [k]: 1 },
        events: [r],
        hits: r.hits,
        last_seen: r.last_seen,
      });
    }
  }
  return [...map.values()];
}
