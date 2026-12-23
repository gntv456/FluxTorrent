import { describe, it, expect } from "vitest";
import {
  parseViewState,
  buildViewHref,
  DEFAULT_STATE,
  mapTicketStatus,
} from "@/lib/staffbox-view";

/** IA v2.3：管理组信箱三视图的 URL ⇄ 状态契约。
 *  解析与生成各只有一处实现（lib/staffbox-view.ts），组件不再各自读
 *  searchParams。这里钉死：缺省值、非法值回退、参数不共用（desk 用
 *  status、alerts 用 answered/cat）、缺省不进 URL、往返一致、
 *  以及合并页签的兼容——旧链接 ?view=ticket 不死，落 desk。 */

describe("staffbox 视图状态：解析", () => {
  it("空地址 → desk / 待答复 / 告警待处理", () => {
    expect(parseViewState("")).toEqual(DEFAULT_STATE);
    expect(parseViewState("?foo=bar")).toEqual(DEFAULT_STATE);
  });

  it("三视图各自可直达", () => {
    expect(parseViewState("?view=desk").view).toBe("desk");
    expect(parseViewState("?view=alerts").view).toBe("alerts");
    expect(parseViewState("?view=pm").view).toBe("pm");
  });

  it("未知 view 回退 desk（不抛、不空白）", () => {
    for (const bad of ["?view=", "?view=xyz", "?view=DESK", "?view=0"]) {
      expect(parseViewState(bad).view).toBe("desk");
    }
  });

  it("合并页签：旧 ?view=ticket 落 desk（不再有工单页签）", () => {
    const t = parseViewState("?view=ticket");
    expect(t.view).toBe("desk");
    expect(t.deskFilter).toBe("open");
  });

  it("合并页签：旧工单 status 按语义映射到子筛选", () => {
    // 0/1 → 待答复；2 → 待确认；3 → 已关闭；全部/非法 → 待答复
    expect(parseViewState("?view=ticket&status=0").deskFilter).toBe("open");
    expect(parseViewState("?view=ticket&status=1").deskFilter).toBe("open");
    expect(parseViewState("?view=ticket&status=2").deskFilter).toBe("2");
    expect(parseViewState("?view=ticket&status=3").deskFilter).toBe("3");
    expect(parseViewState("?view=ticket&status=").deskFilter).toBe("open");
    expect(parseViewState("?view=ticket&status=9").deskFilter).toBe("open");
    expect(mapTicketStatus("2")).toBe("2");
    expect(mapTicketStatus(null)).toBe("open");
  });

  it("desk：status 只认 open/2/3，缺省 open，非法回退 open", () => {
    expect(parseViewState("?view=desk").deskFilter).toBe("open");
    expect(parseViewState("?view=desk&status=2").deskFilter).toBe("2");
    expect(parseViewState("?view=desk&status=3").deskFilter).toBe("3");
    expect(parseViewState("?view=desk&status=open").deskFilter).toBe("open");
    for (const bad of ["0", "1", "4", "all", "x", ""]) {
      const got = parseViewState(`?view=desk&status=${bad}`);
      expect(got.deskFilter).toBe("open");
    }
  });

  it("alerts：缺省 answered=0（只看待处理），认 0/1/all", () => {
    expect(parseViewState("?view=alerts").answered).toBe("0");
    expect(parseViewState("?view=alerts&answered=1").answered).toBe("1");
    expect(parseViewState("?view=alerts&answered=all").answered).toBe("all");
    expect(parseViewState("?view=alerts&answered=7").answered).toBe("0");
  });

  it("answered 与 status 不跨视图串味：alerts 忽略 status，desk 忽略 answered", () => {
    const d = parseViewState("?view=desk&status=2&answered=1");
    expect(d.deskFilter).toBe("2");
    expect(d.answered).toBe("0");
    const a = parseViewState("?view=alerts&status=3&answered=all");
    expect(a.answered).toBe("all");
    expect(a.deskFilter).toBe("open");
  });

  it("alerts：cat 只认 6 个合法类，非法/其它视图回退空（= 全部）", () => {
    const all = ["cheat", "traffic", "infra", "torrent", "security", "other"];
    for (const c of all) {
      expect(parseViewState(`?view=alerts&cat=${c}`).cat).toBe(c);
    }
    for (const bad of ["nope", "CHEAT", "", "1"]) {
      expect(parseViewState(`?view=alerts&cat=${bad}`).cat).toBe("");
    }
    expect(parseViewState("?view=desk&cat=cheat").cat).toBe("");
  });

  it("pm 不带子参数", () => {
    const p = parseViewState("?view=pm&answered=1&status=2");
    expect(p.answered).toBe("0");
    expect(p.deskFilter).toBe("open");
  });
});

describe("staffbox 视图状态：生成", () => {
  it("缺省状态生成干净地址（不带任何参数）", () => {
    expect(buildViewHref(DEFAULT_STATE)).toBe("/staffbox");
    expect(
      buildViewHref({
        view: "desk", deskFilter: "open", answered: "0", cat: "",
      }),
    ).toBe("/staffbox");
  });

  it("desk 子筛选：open 不进 URL；待确认/已关闭以 status 进", () => {
    const d = (deskFilter: "open" | "2" | "3") =>
      buildViewHref({ view: "desk", deskFilter, answered: "0", cat: "" });
    expect(d("open")).toBe("/staffbox");
    expect(d("2")).toBe("/staffbox?status=2");
    expect(d("3")).toBe("/staffbox?status=3");
  });

  it("alerts 缺省 answered=0 不进 URL；1/all 才进", () => {
    const a = (answered: "0" | "1" | "all") =>
      buildViewHref({
        view: "alerts", deskFilter: "open", answered, cat: "",
      });
    expect(a("0")).toBe("/staffbox?view=alerts");
    expect(a("1")).toBe("/staffbox?view=alerts&answered=1");
    expect(a("all")).toBe("/staffbox?view=alerts&answered=all");
  });

  it("alerts 的 cat 进 URL；空 cat（全部）不进", () => {
    const a = (cat: "" | "cheat") =>
      buildViewHref({
        view: "alerts", deskFilter: "open", answered: "0", cat,
      });
    expect(a("cheat")).toBe("/staffbox?view=alerts&cat=cheat");
    expect(a("")).toBe("/staffbox?view=alerts");
  });

  it("往返一致：parse(build(s)) == s（所有合法状态）", () => {
    const states = [
      DEFAULT_STATE,
      { view: "desk", deskFilter: "2", answered: "0", cat: "" },
      { view: "desk", deskFilter: "3", answered: "0", cat: "" },
      { view: "alerts", deskFilter: "open", answered: "0", cat: "" },
      { view: "alerts", deskFilter: "open", answered: "1", cat: "" },
      { view: "alerts", deskFilter: "open", answered: "all", cat: "" },
      { view: "alerts", deskFilter: "open", answered: "0", cat: "infra" },
      { view: "pm", deskFilter: "open", answered: "0", cat: "" },
    ] as const;
    for (const s of states) {
      const href = buildViewHref(s);
      const back = parseViewState(href.slice("/staffbox".length));
      expect(back).toEqual(s);
    }
  });
});
