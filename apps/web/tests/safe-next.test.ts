import { describe, expect, it } from "vitest";
import { DEFAULT_NEXT, isSafeNextPath, safeNextPath } from "../lib/safe-next";

describe("safeNextPath", () => {
  it("keeps ordinary in-site paths", () => {
    expect(safeNextPath("/torrents")).toBe("/torrents");
    expect(safeNextPath("/forums/topic/12?page=2#p3")).toBe(
      "/forums/topic/12?page=2#p3",
    );
    expect(safeNextPath("/usercp")).toBe("/usercp");
  });

  it("falls back when the parameter is missing", () => {
    expect(safeNextPath(null)).toBe(DEFAULT_NEXT);
    expect(safeNextPath(undefined)).toBe(DEFAULT_NEXT);
    expect(safeNextPath("")).toBe(DEFAULT_NEXT);
  });

  it("rejects absolute and protocol-relative URLs", () => {
    expect(safeNextPath("https://evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("//evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("///evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("javascript:alert(1)")).toBe(DEFAULT_NEXT);
  });

  it("rejects backslash variants that normalise to a foreign host", () => {
    // WHATWG URL treats `\` as `/` for special schemes: /\evil == //evil
    expect(safeNextPath("/\\evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("/\\evil.example/path")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("\\\\evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("/a\\b")).toBe(DEFAULT_NEXT);
  });

  it("rejects control characters and whitespace that fold into //", () => {
    expect(safeNextPath("/\t/evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("/ /evil.example")).toBe(DEFAULT_NEXT);
    expect(safeNextPath("/\u0000/evil.example")).toBe(DEFAULT_NEXT);
  });

  it("rejects oversized values", () => {
    expect(isSafeNextPath("/" + "a".repeat(2048))).toBe(false);
  });

  it("exposes the predicate consistently with the resolver", () => {
    for (const v of ["/ok", "//x", "/\\x", "x", ""]) {
      expect(safeNextPath(v) === v).toBe(isSafeNextPath(v));
    }
  });
});
