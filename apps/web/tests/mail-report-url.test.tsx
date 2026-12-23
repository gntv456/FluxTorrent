import { describe, it, expect } from "vitest";
import {
  legacyReportsHref,
  reportComposeHref,
} from "@/lib/mail-redirect";
import {
  isReportType,
  reportPreset,
  REPORT_TYPES,
} from "@/components/mail/mail-report";

const q = (href: string) => new URLSearchParams(href.split("?")[1] ?? "");

describe("举报弹窗地址（IA v2.6）", () => {
  it("空表单：compose=report + 缺省类型，不带 rid", () => {
    const h = reportComposeHref(null, null);
    expect(h).toBe("/mail?compose=report&report=torrent");
    expect(h).not.toContain("rid=");
  });

  it("深链：类型 + 对象 id 都预填", () => {
    expect(reportComposeHref("torrent", 52481)).toBe(
      "/mail?compose=report&report=torrent&rid=52481",
    );
    expect(reportComposeHref("user", "42")).toContain("report=user&rid=42");
  });

  it("非法类型回落 torrent；非数字 id 不预填（不把垃圾塞进表单）", () => {
    expect(reportComposeHref("evil", 1)).toContain("report=torrent");
    expect(reportComposeHref("torrent", "12a")).not.toContain("rid=");
    expect(reportComposeHref("torrent", -1)).not.toContain("rid=");
    expect(reportComposeHref("torrent", "")).not.toContain("rid=");
    // 超过 i64 量级的串也不预填（Number 会丢精度）
    expect(reportComposeHref("torrent", "9".repeat(19))).not.toContain("rid=");
  });

  it("弹窗预填与地址生成是同一套解析（往返一致）", () => {
    for (const t of REPORT_TYPES) {
      const r = reportPreset(q(reportComposeHref(t, 777)));
      expect(r.open).toBe(true);
      expect(r.preset).toEqual({ type: t, id: "777" });
    }
    // 不是举报的 compose 不开弹窗
    expect(reportPreset(q("/mail?compose=new")).open).toBe(false);
    expect(reportPreset(q("/mail?v=pm")).open).toBe(false);
    expect(reportPreset(null).open).toBe(false);
  });

  it("reportPreset 对垃圾参数回落缺省，不抛", () => {
    expect(reportPreset(q("/mail?compose=report&report=x&rid=y")).preset)
      .toEqual({ type: "torrent", id: "" });
    expect(isReportType("torrent")).toBe(true);
    expect(isReportType(undefined)).toBe(false);
  });
});

describe("旧 /reports 的去向", () => {
  it("带 type/id 的深链不分身份，一律进信箱举报弹窗（预填）", () => {
    const deep = { type: "torrent", id: "52481" };
    expect(legacyReportsHref(deep, false)).toBe(
      "/mail?compose=report&report=torrent&rid=52481",
    );
    expect(legacyReportsHref(deep, true)).toBe(
      legacyReportsHref(deep, false),
    );
    // 数组形态（?id=1&id=2）取第一个
    expect(legacyReportsHref({ id: ["3", "4"] }, false)).toContain("rid=3");
  });

  it("裸 /reports：员工 → 工作台举报页签，会员 → 信箱空表单", () => {
    // ?panel=reports：工作台不读 URL 会落在「事件」页签，带角标点进来对不上
    expect(legacyReportsHref({}, true)).toBe("/cheaterbox?panel=reports");
    expect(legacyReportsHref({}, false)).toBe(
      "/mail?compose=report&report=torrent",
    );
  });
});
