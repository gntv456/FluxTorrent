import { describe, expect, it } from "vitest";
import { groupByUser, kindOf } from "@/components/cheat-events-group";
import type { CheatEventRow } from "@/components/cheat-events-table";

/**
 * 作弊事件按用户折叠（2026-12-23）。
 *
 * 背景是线上实测：待办 802 行里 73% 来自 2 个人（yzmdc 辅 385 颗种 ⇒
 * 385 行 reset），信箱看着「人多」其实行数 ≠ 人数。这里钉住折叠逻辑：
 * 同用户合并、类型分计、hits 求和、顺序按最近命中。
 */

function ev(
  user_id: number,
  agent: string,
  hits: number,
  last_seen: string,
): CheatEventRow {
  return {
    id: Math.random(),
    user_id,
    username: `u${user_id}`,
    agent,
    peer_ip: null,
    reason: "r",
    hits,
    first_seen: last_seen,
    last_seen,
    resolved_at: null,
  };
}

describe("kindOf", () => {
  it("按 agent 前缀分类型，speed 与 reset 是两类不合并", () => {
    expect(kindOf("ghost:abcd1234")).toBe("ghost");
    expect(kindOf("speed:42")).toBe("speed");
    expect(kindOf("reset:42")).toBe("reset");
    expect(kindOf("torrent:5")).toBe("gap");
    expect(kindOf("login_ip_spread")).toBe("ip");
  });

  it("无前缀的 agent 原样返回（bitthief / down_under 等）", () => {
    expect(kindOf("bitthief")).toBe("bitthief");
    expect(kindOf("nearcap:9")).toBe("nearcap");
  });
});

describe("groupByUser", () => {
  it("同用户多行折叠成一组，hits 求和，类型分计", () => {
    const rows = [
      ev(1, "reset:100", 1, "2026-12-20T00:00:00Z"),
      ev(1, "reset:101", 2, "2026-12-21T00:00:00Z"),
      ev(1, "speed:102", 5, "2026-12-19T00:00:00Z"),
    ];
    const g = groupByUser(rows);
    expect(g).toHaveLength(1);
    expect(g[0].user_id).toBe(1);
    expect(g[0].hits).toBe(8);
    expect(g[0].kinds).toEqual({ reset: 2, speed: 1 });
    expect(g[0].events).toHaveLength(3);
  });

  it("不同用户不合并，保持首次出现顺序（后端已按 last_seen 倒序）", () => {
    const rows = [
      ev(7, "reset:1", 1, "2026-12-22T00:00:00Z"),
      ev(3, "reset:2", 1, "2026-12-21T00:00:00Z"),
      ev(7, "reset:3", 1, "2026-12-20T00:00:00Z"),
    ];
    const g = groupByUser(rows);
    expect(g.map((x) => x.user_id)).toEqual([7, 3]);
  });

  it("组的 last_seen 取组内最大值", () => {
    const rows = [
      ev(1, "reset:1", 1, "2026-12-20T00:00:00Z"),
      ev(1, "reset:2", 1, "2026-12-23T00:00:00Z"),
      ev(1, "reset:3", 1, "2026-12-22T00:00:00Z"),
    ];
    expect(groupByUser(rows)[0].last_seen).toBe("2026-12-23T00:00:00Z");
  });

  it("空输入给空数组", () => {
    expect(groupByUser([])).toEqual([]);
  });

  it("user_id=0 的系统事件按 agent 分开，不与真实用户混组", () => {
    const rows = [
      ev(0, "torrent:23926", 946, "2026-11-26T00:00:00Z"),
      ev(0, "torrent:23927", 2, "2026-11-27T00:00:00Z"),
      ev(7, "reset:1", 1, "2026-11-28T00:00:00Z"),
    ];
    const g = groupByUser(rows);
    expect(g).toHaveLength(3);
    expect(g.map((x) => x.key)).toEqual([
      "system:torrent:23926",
      "system:torrent:23927",
      "user:7",
    ]);
    expect(g[0].isSystem).toBe(true);
    expect(g[2].isSystem).toBe(false);
    expect(g[0].kinds).toEqual({ gap: 1 });
  });

  it("50 条 uid A + 1 条 uid B：两组都在，不是一组吃掉全部", () => {
    const rows = Array.from({ length: 50 }, (_, i) =>
      ev(7, `reset:${i}`, 1, "2026-12-24T00:00:00Z"),
    );
    rows.push(ev(8, "ghost:aa", 1, "2026-12-23T00:00:00Z"));
    const g = groupByUser(rows);
    expect(g).toHaveLength(2);
    expect(g[0].events).toHaveLength(50);
    expect(g[1].user_id).toBe(8);
  });
});
