import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("全站页面级 IA 合同（2026-12-26）", () => {
  it("收益排除明细回到真实种子详情路由", () => {
    const source = read("app/(main)/my-spark/_parts/excluded-note.tsx");
    expect(source).toContain("href={`/torrent/${d.torrent_id}`}");
    expect(source).not.toContain("href={`/torrents/${d.torrent_id}`}");
  });

  it("种子统计里的会员链接使用 /users/:id 真实路由", () => {
    for (const file of [
      "components/seed-stats-card.tsx",
      "components/staff-tools-seedstats.tsx",
    ]) {
      const source = read(file);
      expect(source).toContain("href={`/users/${r.user_id}`}");
      expect(source).not.toContain("href={`/user/${r.user_id}`}");
    }
  });

  it("绩效记录表把 thead 放在 tbody 外，首屏不触发 hydration mismatch", () => {
    const source = read("app/(main)/jixiao/_parts/jixiao-claim-table.tsx");
    expect(source.indexOf("<thead>")).toBeLessThan(source.indexOf("<tbody>"));
  });

  it("旧 API 缺少会话接口时，信箱回落到已有消息列表接口", () => {
    const source = read("components/mail/use-mail-state.ts");
    expect(source).toContain("e.status !== 404");
    expect(source).toContain('fallbackMessages("/api/v1/messages/inbox")');
    expect(source).toContain('fallbackMessages("/api/v1/messages/sent")');
  });
});
