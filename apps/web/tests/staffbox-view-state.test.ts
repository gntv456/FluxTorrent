import { describe, it, expect } from "vitest";
import {
  parseViewState,
  buildViewHref,
  DEFAULT_STATE,
} from "@/lib/staffbox-view";

/** IA v2.2：管理组信箱四视图的 URL ⇄ 状态契约。
 *  解析与生成各只有一处实现（lib/staffbox-view.ts），组件不再各自读
 *  searchParams。这里钉死：缺省值、非法值回退、参数不共用（desk 用
 *  answered、ticket 用 status）、缺省不进 URL、往返一致。 */

describe("staffbox 视图状态：解析", () => {
  it("空地址 → desk / 未答复 / 工单全部", () => {
    expect(parseViewState("")).toEqual(DEFAULT_STATE);
    expect(parseViewState("?foo=bar")).toEqual(DEFAULT_STATE);
  });

  it("四视图各自可直达", () => {
    expect(parseViewState("?view=desk").view).toBe("desk");
    expect(parseViewState("?view=alerts").view).toBe("alerts");
    expect(parseViewState("?view=ticket").view).toBe("ticket");
    expect(parseViewState("?view=pm").view).toBe("pm");
  });

  it("未知 view 回退 desk（不抛、不空白）", () => {
    for (const bad of ["?view=", "?view=xyz", "?view=DESK", "?view=0"]) {
      expect(parseViewState(bad).view).toBe("desk");
    }
  });

  it("desk：answered 只认 0/1，非法回退 0", () => {
    expect(parseViewState("?view=desk&answered=1").answered).toBe("1");
    expect(parseViewState("?view=desk&answered=0").answered).toBe("0");
    for (const bad of ["2", "all", "true", "x", ""]) {
      expect(parseViewState(`?view=desk&answered=${bad}`).answered).toBe("0");
    }
  });

  it("alerts：缺省 answered=0（只看待处理），认 0/1/all", () => {
    expect(parseViewState("?view=alerts").answered).toBe("0");
    expect(parseViewState("?view=alerts&answered=1").answered).toBe("1");
    expect(parseViewState("?view=alerts&answered=all").answered).toBe("all");
    expect(parseViewState("?view=alerts&answered=7").answered).toBe("0");
  });

  it("ticket：status 只认 0..3，缺省为空（全部），非法回退空", () => {
    expect(parseViewState("?view=ticket").ticketStatus).toBe("");
    for (const ok of ["0", "1", "2", "3"]) {
      expect(parseViewState(`?view=ticket&status=${ok}`).ticketStatus).toBe(ok);
    }
    for (const bad of ["4", "-1", "x", "all", ""]) {
      const got = parseViewState(`?view=ticket&status=${bad}`);
      expect(got.ticketStatus).toBe("");
    }
  });

  it("answered 与 status 不跨视图串味：desk 忽略 status，ticket 忽略 answered", () => {
    const d = parseViewState("?view=desk&status=2&answered=1");
    expect(d.ticketStatus).toBe("");
    expect(d.answered).toBe("1");
    const t = parseViewState("?view=ticket&answered=all&status=3");
    expect(t.answered).toBe("0");
    expect(t.ticketStatus).toBe("3");
  });

  it("alerts：cat 只认 6 个合法类，非法/其它视图回退空（= 全部）", () => {
    const all = ["cheat", "traffic", "infra", "torrent", "security", "other"];
    for (const c of all) {
      expect(parseViewState(`?view=alerts&cat=${c}`).cat).toBe(c);
    }
    for (const bad of ["nope", "CHEAT", "", "1"]) {
      expect(parseViewState(`?view=alerts&cat=${bad}`).cat).toBe("");
    }
    // cat 只属于 alerts
    expect(parseViewState("?view=desk&cat=cheat").cat).toBe("");
    expect(parseViewState("?view=ticket&cat=cheat").cat).toBe("");
  });

  it("pm 不带子参数", () => {
    const p = parseViewState("?view=pm&answered=1&status=2");
    expect(p.answered).toBe("0");
    expect(p.ticketStatus).toBe("");
  });
});

describe("staffbox 视图状态：生成", () => {
  it("缺省状态生成干净地址（不带任何参数）", () => {
    expect(buildViewHref(DEFAULT_STATE)).toBe("/staffbox");
    expect(
      buildViewHref({ view: "desk", answered: "0", ticketStatus: "", cat: "" }),
    ).toBe("/staffbox");
  });

  it("alerts 缺省 answered=0 不进 URL；1/all 才进", () => {
    const a = (answered: "0" | "1" | "all") =>
      buildViewHref({
        view: "alerts", answered, ticketStatus: "", cat: "",
      });
    expect(a("0")).toBe("/staffbox?view=alerts");
    expect(a("1")).toBe("/staffbox?view=alerts&answered=1");
    expect(a("all")).toBe("/staffbox?view=alerts&answered=all");
  });

  it("ticket 的 status 用独立参数名，不与 answered 混用", () => {
    const h = buildViewHref({
      view: "ticket", answered: "0", ticketStatus: "2", cat: "",
    });
    expect(h).toBe("/staffbox?view=ticket&status=2");
    expect(h).not.toContain("answered");
  });

  it("alerts 的 cat 进 URL；空 cat（全部）不进", () => {
    const a = (cat: "" | "cheat") =>
      buildViewHref({
        view: "alerts", answered: "0", ticketStatus: "", cat,
      });
    expect(a("cheat")).toBe("/staffbox?view=alerts&cat=cheat");
    expect(a("")).toBe("/staffbox?view=alerts");
  });

  it("desk 的已答复子筛选进 URL", () => {
    expect(
      buildViewHref({ view: "desk", answered: "1", ticketStatus: "", cat: "" }),
    ).toBe("/staffbox?answered=1");
  });

  it("往返一致：parse(build(s)) == s（所有合法状态）", () => {
    const states = [
      DEFAULT_STATE,
      { view: "desk", answered: "1", ticketStatus: "", cat: "" },
      { view: "alerts", answered: "0", ticketStatus: "", cat: "" },
      { view: "alerts", answered: "1", ticketStatus: "", cat: "" },
      { view: "alerts", answered: "all", ticketStatus: "", cat: "" },
      { view: "ticket", answered: "0", ticketStatus: "", cat: "" },
      { view: "ticket", answered: "0", ticketStatus: "0", cat: "" },
      { view: "ticket", answered: "0", ticketStatus: "3", cat: "" },
      { view: "pm", answered: "0", ticketStatus: "", cat: "" },
    ] as const;
    for (const s of states) {
      const href = buildViewHref(s);
      const back = parseViewState(href.slice("/staffbox".length));
      expect(back).toEqual(s);
    }
  });
});
