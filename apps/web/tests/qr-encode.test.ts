import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";

import { encodeQr, buildMatrix } from "@/lib/qr-matrix";
import { buildCodewords, chooseVersion } from "@/lib/qr-data";

/**
 * 零依赖 QR 编码器的正确性夹具。
 *
 * 期望值不是手写的：由 node-qrcode 1.5.4 按 byte 模式 + 纠错级 L 生成后
 * 固化在这里（CI 里没有参照库）。矩阵哈希 = 行优先把深色记 1、浅色记 0
 * 拼成位串后的 sha256 前 16 位。另有两个独立解码器（jsQR 7/7、OpenCV）
 * 在本地渲染回读验证过，见提交说明。
 */

const URI =
  "otpauth://totp/FluxTorrent:donna?secret=JBSWY3DPEHPK3PXP&issuer=FluxTorrent";
const URI_CN =
  "otpauth://totp/%E5%90%8C%E7%B1%BB%E7%AB%99%E5%A0%82%20PT:donna" +
  "?secret=JBSWY3DPEHPK3PXPJBSWY3DP" +
  "&issuer=%E5%90%8C%E7%B1%BB%E7%AB%99%E5%A0%82%20PT";

function hash(m: boolean[][]): string {
  let bits = "";
  for (const row of m) for (const v of row) bits += v ? "1" : "0";
  return createHash("sha256").update(bits).digest("hex").slice(0, 16);
}

/** 参照库输出：版本 / 边长 / 自动掩码 / 深色数 / 矩阵哈希 */
const FIXTURES: Array<[string, number, number, number, number, string]> = [
  [URI, 4, 33, 2, 527, "0443057fa12914b9"],
  [URI_CN, 7, 45, 6, 1062, "f607a5dcd50a88b6"],
  ["a", 1, 21, 3, 222, "2a29499fa66525ef"],
  ["https://example.com/", 2, 25, 3, 334, "4b78dc1d9274daf4"],
  ["x".repeat(300), 11, 61, 0, 1932, "d0e99d48c1aa34f5"],
  ["y".repeat(1000), 22, 105, 1, 5685, "519a0c2903482a47"],
];

describe("encodeQr：与参照实现逐位一致", () => {
  for (const [text, version, size, , dark, sha] of FIXTURES) {
    it(`${text.length} 字节 → v${version} ${size}×${size}`, () => {
      const m = encodeQr(text);
      expect(m).toHaveLength(size);
      expect(m.every((r) => r.length === size)).toBe(true);
      expect(m.flat().filter(Boolean)).toHaveLength(dark);
      expect(hash(m)).toBe(sha);
    });
  }

  it("自动掩码的选择与参照一致", () => {
    for (const [text, version, , mask] of FIXTURES) {
      const { codewords } = buildCodewords(new TextEncoder().encode(text));
      // 对 8 个固定掩码分别出图，找出与自动结果相同的那一个
      const auto = hash(encodeQr(text));
      const hits = [0, 1, 2, 3, 4, 5, 6, 7].filter(
        (k) => hash(buildMatrix(version, codewords, k)) === auto,
      );
      expect(hits).toEqual([mask]);
    }
  });
});

describe("encodeQr：功能图案与边界", () => {
  const m = encodeQr("a");

  it("三个角的定位图案是 7×7 深框 + 3×3 深心", () => {
    const n = m.length;
    for (const [r0, c0] of [
      [0, 0],
      [0, n - 7],
      [n - 7, 0],
    ]) {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const edge = r === 0 || r === 6 || c === 0 || c === 6;
          const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          expect(m[r0 + r][c0 + c]).toBe(edge || core);
        }
      }
    }
  });

  it("定时图案在第 6 行/列深浅交替", () => {
    for (let i = 8; i < m.length - 8; i++) {
      expect(m[6][i]).toBe(i % 2 === 0);
      expect(m[i][6]).toBe(i % 2 === 0);
    }
  });

  it("固定深色模块 (size-8, 8) 为深色", () => {
    expect(m[m.length - 8][8]).toBe(true);
  });

  it("超过 byte 模式容量（2953 字节）时抛 RangeError", () => {
    expect(() => encodeQr("z".repeat(2953))).not.toThrow();
    expect(() => encodeQr("z".repeat(2954))).toThrow(RangeError);
  });
});

describe("chooseVersion：容量边界", () => {
  it("byte 模式 L 级各版本的首尾字节", () => {
    // 参照库 Version.getCapacity(v, L, BYTE)：v1=17 v9=230 v10=271 v40=2953
    expect(chooseVersion(17)).toBe(1);
    expect(chooseVersion(18)).toBe(2);
    expect(chooseVersion(230)).toBe(9);
    expect(chooseVersion(231)).toBe(10);
    expect(chooseVersion(2953)).toBe(40);
    expect(chooseVersion(2954)).toBe(0);
  });
});
