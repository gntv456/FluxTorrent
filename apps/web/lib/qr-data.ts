/**
 * QR 数据层（纯函数）：字节 → bit 流 → 分块 → Reed-Solomon 纠错 → 交织。
 *
 * 与矩阵层（qr-matrix.ts）分开：这里只产出最终的码字序列，可以独立与
 * 参照实现逐字节对照。模式固定为 byte + 纠错级 L。
 */

import { BLOCKS } from "./qr-tables";

/** byte 模式 + L 级下能装下 byteLen 个字节的最小版本；装不下返回 0 */
export function chooseVersion(byteLen: number): number {
  for (let v = 1; v <= 40; v++) {
    const [total, ec] = BLOCKS[v - 1];
    // 可用 bit = 数据码字×8 − 模式指示符 4 − 字符计数(v1~9 为 8 位，v10+ 为 16 位)
    const countBits = v <= 9 ? 8 : 16;
    const capacityBytes = Math.floor((total - ec) * 8 - 4 - countBits) / 8;
    if (byteLen <= capacityBytes) return v;
  }
  return 0;
}

// ---- GF(2^8)，本原多项式 0x11D --------------------------------------------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/**
 * 多项式除法取余（系数按次数递减排列，除数首项为 1）。
 * 返回长度等于 divisor.length - 1 的余数。
 */
export function polyMod(
  dividend: readonly number[],
  divisor: readonly number[],
): number[] {
  const r = dividend.slice();
  const deg = divisor.length - 1;
  for (let i = 0; i + deg < r.length; i++) {
    const lead = r[i];
    if (lead === 0) continue;
    for (let j = 1; j <= deg; j++) {
      r[i + j] ^= gfMul(divisor[j], lead);
    }
  }
  return r.slice(-deg);
}

/** 生成多项式 ∏(x − α^i)，i ∈ [0, degree)，系数按次数递减，首项为 1 */
export function ecGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let k = 0; k < poly.length; k++) {
      next[k] ^= poly[k];
      next[k + 1] ^= gfMul(poly[k], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** RS 纠错码字：data 后补 degree 个 0，除以生成多项式取余 */
function rsEncode(data: readonly number[], degree: number): number[] {
  const padded = [...data, ...new Array<number>(degree).fill(0)];
  return polyMod(padded, cachedGen(degree));
}

const genCache = new Map<number, number[]>();
function cachedGen(degree: number): number[] {
  let g = genCache.get(degree);
  if (!g) {
    g = ecGenerator(degree);
    genCache.set(degree, g);
  }
  return g;
}

/** 最终码字序列 + 版本号；装不下时抛 RangeError */
export function buildCodewords(bytes: Uint8Array): {
  version: number;
  codewords: number[];
} {
  const version = chooseVersion(bytes.length);
  if (version === 0) {
    throw new RangeError(
      `QR: ${bytes.length} bytes exceed byte-mode capacity`,
    );
  }
  const [total, ecTotal, blocks] = BLOCKS[version - 1];
  const dataTotal = total - ecTotal;

  // ---- bit 流：模式(4) + 字符数(8|16) + 数据 + 终止符 + 填充 ----
  const bits: number[] = [];
  const push = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, dataTotal * 8 - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let i = 0; bits.length < dataTotal * 8; i++) {
    push(i % 2 === 0 ? 0xec : 0x11, 8);
  }

  // ---- 分块 + RS + 交织（短块在前，长块在后） ----
  const data: number[] = [];
  for (let i = 0; i < dataTotal; i++) {
    data.push(
      (bits[i * 8] << 7) | (bits[i * 8 + 1] << 6) | (bits[i * 8 + 2] << 5)
        | (bits[i * 8 + 3] << 4) | (bits[i * 8 + 4] << 3)
        | (bits[i * 8 + 5] << 2) | (bits[i * 8 + 6] << 1) | bits[i * 8 + 7],
    );
  }
  const ecPerBlock = ecTotal / blocks;
  const shortCount = blocks - (dataTotal % blocks);
  const shortLen = Math.floor(dataTotal / blocks);
  const dcBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < blocks; b++) {
    const size = b < shortCount ? shortLen : shortLen + 1;
    const block = data.slice(offset, offset + size);
    dcBlocks.push(block);
    ecBlocks.push(rsEncode(block, ecPerBlock));
    offset += size;
  }
  const out: number[] = [];
  const maxData = shortLen + (shortCount < blocks ? 1 : 0);
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < blocks; b++) {
      if (i < dcBlocks[b].length) out.push(dcBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < blocks; b++) out.push(ecBlocks[b][i]);
  }
  return { version, codewords: out };
}
