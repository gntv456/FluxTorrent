/**
 * 作弊事件按用户聚合（2026-12-23；2026-12-24 改全量/系统组）。
 *
 * 后端 `/admin/cheat-events?grouped=1` 返回全部匹配行 + 真实 total；前端
 * 按 key 折叠，不能再先按事件截 50 行（否则单个高频用户会饿死其他人）。
 * user_id=0 是种子级系统审计的占位，不是真人：按 agent 单独成组，不拼
 * 用户组，也不生成 /users/0 链接。
 */

import type { CheatEventRow } from "./cheat-event-detail-row";

export interface UserGroup {
  /** 稳定组 key：`user:{id}` 或 `system:{agent}` */
  key: string;
  user_id: number;
  /** user_id=0 的种子级系统事件（不是真实用户） */
  isSystem: boolean;
  username: string | null;
  /** 该用户各类型的事件行数，如 `{ reset: 15, speed: 2 }` */
  kinds: Record<string, number>;
  /** 命中总次数（hits 求和） */
  hits: number;
  /** 最近命中时间（组内 max） */
  last_seen: string;
  events: CheatEventRow[];
}

/** agent → 类型短标签。与 cheat-event-detail-row.tsx 的 kindLabel 同口径。 */
export function kindOf(agent: string): string {
  if (agent.startsWith("ghost:")) return "ghost";
  if (agent.startsWith("speed:")) return "speed";
  if (agent.startsWith("reset:")) return "reset";
  if (agent.startsWith("torrent:")) return "gap";
  if (agent === "login_ip_spread") return "ip";
  return agent.split(":")[0];
}

/** 按真实用户/系统事件折叠。输入按 last_seen 倒序时，输出保持该顺序。 */
export function groupByUser(rows: CheatEventRow[]): UserGroup[] {
  const map = new Map<string, UserGroup>();
  for (const r of rows) {
    const k = kindOf(r.agent);
    const isSystem = r.user_id === 0;
    const key = isSystem ? `system:${r.agent}` : `user:${r.user_id}`;
    const g = map.get(key);
    if (g) {
      g.events.push(r);
      g.hits += r.hits;
      g.kinds[k] = (g.kinds[k] || 0) + 1;
      if (r.last_seen > g.last_seen) g.last_seen = r.last_seen;
    } else {
      map.set(key, {
        key,
        user_id: r.user_id,
        isSystem,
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
