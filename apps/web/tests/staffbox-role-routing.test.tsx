import { describe, it, expect } from "vitest";
import { legacyMailHref, legacyMailTarget } from "@/lib/mail-redirect";
import {
  isStaffFromBadges,
  resolveIsStaff,
  resolveView,
  visibleViews,
} from "@/components/mail/types";
import { navCount } from "@/components/mail/mail-sidebar";

/** P-594（原 staffbox-role-routing）：会员不能撞员工队列的 403。
 *  旧页靠一次 redirect("/contactstaff")；信箱重设计（2026-12-23）后同一
 *  不变量分两层住：转发层把旧方言映射到 /mail，渲染层按身份回落视图。 */

describe("旧信箱路由 → /mail 的转发映射", () => {
  it("/messages 缺省落私信；?box=sent 落已发送", () => {
    expect(legacyMailTarget("/messages", {})).toEqual({ v: "pm" });
    expect(legacyMailTarget("/messages", { box: "sent" })).toEqual({
      v: "sent",
    });
  });

  it("/messages 的文件夹 / 未读筛选没有对应视图：落私信不报错", () => {
    expect(legacyMailTarget("/messages", { box: "3" }).v).toBe("pm");
    expect(legacyMailTarget("/messages", { unread: "true" }).v).toBe("pm");
  });

  it("/notifications → 通知", () => {
    expect(legacyMailTarget("/notifications", {})).toEqual({ v: "notices" });
  });

  it("/staffbox 缺省与 ?view=desk 落用户来信；?view=alerts 落系统告警", () => {
    expect(legacyMailTarget("/staffbox", {}).v).toBe("inbox");
    expect(legacyMailTarget("/staffbox", { view: "desk" }).v).toBe("inbox");
    expect(legacyMailTarget("/staffbox", { view: "alerts" }).v).toBe("alerts");
  });

  it("/contactstaff → 我的工单（会员直接看工单列表）", () => {
    expect(legacyMailTarget("/contactstaff", {})).toEqual({ v: "tickets" });
  });

  it("旧 staffbox 的 pm 深链落管理组回信，desk 的 status 2/3 落子筛选", () => {
    expect(legacyMailTarget("/staffbox", { view: "pm" })).toEqual({
      v: "replies",
    });
    expect(legacyMailTarget("/staffbox", {
      view: "desk", status: "2",
    })).toEqual({ v: "inbox", f: "2" });
    expect(legacyMailTarget("/staffbox", {
      view: "ticket", status: "3", id: "7",
    })).toEqual({ v: "inbox", f: "3", id: 7 });
    expect(legacyMailHref("/staffbox", { view: "desk", status: "2" }))
      .toBe("/mail?v=inbox&f=2");
  });

  it("旧 alerts 的归档/全部/分类筛选原样带入 /mail（不再降级）", () => {
    expect(legacyMailTarget("/staffbox", {
      view: "alerts", answered: "1",
    })).toEqual({ v: "alerts", state: "1" });
    expect(legacyMailTarget("/staffbox", {
      view: "alerts", cat: "cheat",
    })).toEqual({ v: "alerts", cat: "cheat" });
    expect(legacyMailTarget("/staffbox", { view: "alerts" }))
      .toEqual({ v: "alerts" });
    expect(legacyMailHref("/staffbox", {
      view: "alerts", answered: "all",
    })).toBe("/mail?v=alerts&state=all");
    expect(legacyMailHref("/staffbox", {
      view: "alerts", answered: "1", cat: "cheat",
    })).toBe("/mail?v=alerts&state=1&cat=cheat");
    expect(legacyMailHref("/staffbox", {
      view: "alerts", answered: "0", cat: "bogus",
    })).toBe("/mail?v=alerts");
    expect(legacyMailTarget("/staffbox", {
      view: "alerts", state: "all",
    })).toEqual({ v: "alerts", state: "all" });
  });

  it("选中行 id 透传；非法 id 丢弃", () => {
    expect(legacyMailTarget("/contactstaff", { id: "42" })).toEqual({
      v: "tickets",
      id: 42,
    });
    expect(legacyMailTarget("/contactstaff", { id: "abc" })).toEqual({
      v: "tickets",
    });
    expect(legacyMailTarget("/contactstaff", { id: "0" })).toEqual({
      v: "tickets",
    });
  });

  it("数组型查询串取第一个（Next 的 searchParams 允许重复键）", () => {
    const t = legacyMailTarget("/messages", { box: ["sent", "x"] });
    expect(t.v).toBe("sent");
  });

  it("href 只带非空项", () => {
    expect(legacyMailHref("/messages", {})).toBe("/mail?v=pm");
    expect(legacyMailHref("/staffbox", { view: "alerts", id: "7" })).toBe(
      "/mail?v=alerts&id=7",
    );
  });
});

describe("员工专属视图对会员回落（P-594 的新居所）", () => {
  it("会员带 ?v=inbox / ?v=alerts 进来 → 我的工单（不发那个会 403 的请求）", () => {
    expect(resolveView("inbox", false)).toBe("tickets");
    expect(resolveView("alerts", false)).toBe("tickets");
  });

  it("员工照常看到队列", () => {
    expect(resolveView("inbox", true)).toBe("inbox");
    expect(resolveView("alerts", true)).toBe("alerts");
  });

  it("身份未知（null）也回落——2026-12-23 走查抓到：未知按原视图渲染会让会员先吃一口 403", () => {
    expect(resolveView("inbox", null)).toBe("tickets");
    expect(resolveView("alerts", null)).toBe("tickets");
  });

  it("非员工专属视图不受身份影响", () => {
    for (const v of ["pm", "notices", "sent", "tickets", "replies"] as const) {
      expect(resolveView(v, false)).toBe(v);
      expect(resolveView(v, true)).toBe(v);
      expect(resolveView(v, null)).toBe(v);
    }
  });

  it("badges 推断身份：staff=null ⇒ 会员；对象 ⇒ 员工；未到 ⇒ 未知", () => {
    expect(isStaffFromBadges({ staff: null })).toBe(false);
    expect(isStaffFromBadges({ staff: { staffbox: 0 } })).toBe(true);
    expect(isStaffFromBadges({})).toBe(false);
    expect(isStaffFromBadges(null)).toBe(null);
  });

  it("权限覆盖优先于 class：badges 明确拒绝/授予时以权限为准", () => {
    expect(resolveIsStaff(false, true)).toBe(false);
    expect(resolveIsStaff(true, false)).toBe(true);
    expect(resolveIsStaff(null, true)).toBe(true);
    expect(resolveIsStaff(null, null)).toBe(false);
  });

  it("侧栏：会员看不到员工两项；员工七项全有（实测 11 个等级只有两种形态）", () => {
    expect(visibleViews(false)).toEqual([
      "pm", "notices", "sent", "tickets", "replies",
    ]);
    expect(visibleViews(true)).toHaveLength(7);
  });
});

describe("侧栏角标口径（与头像工具行同源 /me/badges）", () => {
  it("私信 = 未读；我的工单 = 待确认；员工两项 = 未答队列 / 未处理告警", () => {
    const b = { unread: 3, tickets: 2, staff: { staffbox: 5, alerts: 1 } };
    expect(navCount("pm", b)).toBe(3);
    expect(navCount("tickets", b)).toBe(2);
    expect(navCount("inbox", b)).toBe(5);
    expect(navCount("alerts", b)).toBe(1);
  });

  it("角标未到或无对应计数时不演数字（返回 0 = 不渲染）", () => {
    expect(navCount("pm", null)).toBe(0);
    expect(navCount("inbox", { unread: 1, staff: null })).toBe(0);
    expect(navCount("notices", { unread: 9 })).toBe(0);
    expect(navCount("sent", { unread: 9 })).toBe(0);
  });
});
