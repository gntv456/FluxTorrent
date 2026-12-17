/**
 * QR 矩阵层（纯函数）：码字序列 → NxN 模块矩阵。
 *
 * 功能图案（定位/定时/对齐）、格式与版本信息、之字形数据放置、掩码选择
 * 均按 ISO/IEC 18004；落位公式经 node-qrcode 1.5.4 逐位核对。
 */

import { penaltyScore } from "./qr-penalty";
import { buildCodewords } from "./qr-data";
import { ALIGN } from "./qr-tables";

export type QrMatrix = boolean[][];

/**
 * 入口：文本 → NxN 模块矩阵（true = 深色）。byte 模式 + 纠错级 L，
 * 自动选版本与掩码。装不下（> 2953 字节）时抛 RangeError。
 */
export function encodeQr(text: string): QrMatrix {
  const { version, codewords } = buildCodewords(new TextEncoder().encode(text));
  return buildMatrix(version, codewords, -1);
}

/** 矩阵容器：值 + 是否功能图案/已占用（掩码不作用于已占用的格） */
class Grid {
  readonly size: number;
  readonly dark: Uint8Array;
  readonly used: Uint8Array;
  constructor(size: number) {
    this.size = size;
    this.dark = new Uint8Array(size * size);
    this.used = new Uint8Array(size * size);
  }
  set(row: number, col: number, value: boolean, reserved = false): void {
    const k = row * this.size + col;
    this.dark[k] = value ? 1 : 0;
    if (reserved) this.used[k] = 1;
  }
  get(row: number, col: number): boolean {
    return this.dark[row * this.size + col] === 1;
  }
  reserved(row: number, col: number): boolean {
    return this.used[row * this.size + col] === 1;
  }
}

/** 定位图案（7×7）及其 1 格白色分隔带 */
function drawFinder(g: Grid, r0: number, c0: number): void {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const row = r0 + r;
      const col = c0 + c;
      if (row < 0 || col < 0 || row >= g.size || col >= g.size) continue;
      const inRing = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const onEdge = (r === 0 || r === 6 || c === 0 || c === 6) && inRing;
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      g.set(row, col, onEdge || inCore, true);
    }
  }
}

function drawFinders(g: Grid): void {
  drawFinder(g, 0, 0);
  drawFinder(g, g.size - 7, 0);
  drawFinder(g, 0, g.size - 7);
}

/** 定时图案：第 6 行 / 第 6 列上深浅交替 */
function drawTiming(g: Grid): void {
  for (let i = 8; i < g.size - 8; i++) {
    const v = i % 2 === 0;
    if (!g.reserved(6, i)) g.set(6, i, v, true);
    if (!g.reserved(i, 6)) g.set(i, 6, v, true);
  }
}

/** 对齐图案（5×5）：中心坐标取自标准表，与定位图案重叠的三个角跳过 */
function drawAlignment(g: Grid, version: number): void {
  const pos = ALIGN[version - 1];
  for (const rowC of pos) {
    for (const colC of pos) {
      const nearFinder =
        (rowC === 6 && colC === 6) ||
        (rowC === 6 && colC === g.size - 7) ||
        (rowC === g.size - 7 && colC === 6);
      if (nearFinder) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const edge = Math.abs(r) === 2 || Math.abs(c) === 2;
          const center = r === 0 && c === 0;
          g.set(rowC + r, colC + c, edge || center, true);
        }
      }
    }
  }
}

// ---- 格式信息（15 位 = 5 位数据 + 10 位 BCH + 掩码 0x5412）------------------

/** (15,5) BCH 生成多项式 G(x) = x^10+x^8+x^5+x^4+x^2+x+1（= 1335） */
const G15 =
  (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
/** 格式信息掩码 */
const G15_MASK = 0b101010000010010;

/** n 的二进制位数（n=0 → 0）。与移位量成对使用，定义必须与标准实现一致 */
function bchDigit(n: number): number {
  let d = 0;
  while (n !== 0) {
    d++;
    n >>>= 1;
  }
  return d;
}

/** 纠错级 L（位 01）+ 掩码号 → 15 位格式信息 */
export function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask;
  let d = data << 10;
  const shift = bchDigit(G15);
  while (bchDigit(d) - shift >= 0) {
    d ^= G15 << (bchDigit(d) - shift);
  }
  return ((data << 10) | d) ^ G15_MASK;
}

/** 18 位版本信息（v ≥ 7）：6 位版本号 + 12 位 BCH，生成式 G18 */
export function versionBits(version: number): number {
  const G18 = 0b1111100100101;
  let d = version << 12;
  const shift = bchDigit(G18);
  while (bchDigit(d) - shift >= 0) {
    d ^= G18 << (bchDigit(d) - shift);
  }
  return (version << 12) | d;
}

// ---- 落位 ----------------------------------------------------------------

/** 格式信息写入两处相同副本（左上 + 右上/左下），外加 1 个固定深色模块 */
function placeFormat(g: Grid, bits: number): void {
  const size = g.size;
  for (let i = 0; i < 15; i++) {
    const mod = ((bits >>> i) & 1) === 1;
    // 竖排（第 8 列）：跳过定时行
    if (i < 6) g.set(i, 8, mod, true);
    else if (i < 8) g.set(i + 1, 8, mod, true);
    else g.set(size - 15 + i, 8, mod, true);
    // 横排（第 8 行）。i=8 落在 c7；i≥9 落在 c6 起向左——c6 是定时列，故跳到 c5
    if (i < 8) g.set(8, size - i - 1, mod, true);
    else if (i < 9) g.set(8, 7, mod, true);
    else g.set(8, 14 - i, mod, true);
  }
  g.set(size - 8, 8, true, true);
}

/** 版本信息（v ≥ 7）：18 位写两处，左下 6×3 块与右上 3×6 块互为转置 */
function placeVersion(g: Grid, bits: number): void {
  const size = g.size;
  for (let i = 0; i < 18; i++) {
    const row = Math.floor(i / 3);
    const col = (i % 3) + size - 11;
    const mod = ((bits >>> i) & 1) === 1;
    g.set(row, col, mod, true);
    g.set(col, row, mod, true);
  }
}

// ---- 数据放置与掩码 --------------------------------------------------------

/** 8 个掩码图案：true = 翻转该模块 */
const MASKS: ReadonlyArray<(i: number, j: number) => boolean> = [
  (i, j) => (i + j) % 2 === 0,
  (i, j) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
];

/** 之字形放置：从右下角起，双列交替向上/向下；第 6 列跳过 */
function placeData(g: Grid, codewords: readonly number[]): void {
  const size = g.size;
  let inc = -1;
  let row = size - 1;
  let bit = 7;
  let byte = 0;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (;;) {
      for (let c = 0; c < 2; c++) {
        if (!g.reserved(row, col - c)) {
          const inRange = byte < codewords.length;
          const dark = inRange && ((codewords[byte] >>> bit) & 1) === 1;
          g.set(row, col - c, dark);
          bit--;
          if (bit === -1) {
            byte++;
            bit = 7;
          }
        }
      }
      row += inc;
      if (row < 0 || size <= row) {
        row -= inc;
        inc = -inc;
        break;
      }
    }
  }
}

/**
 * 组装完整矩阵。mask 传 0~7 用指定掩码；传 -1 自动在 8 个掩码里选惩罚分
 * 最低的（并列取序号小者，与常见实现一致）。
 */
export function buildMatrix(
  version: number,
  codewords: readonly number[],
  mask = -1,
): QrMatrix {
  const size = version * 4 + 17;
  const g = new Grid(size);
  drawFinders(g);
  drawTiming(g);
  drawAlignment(g, version);
  // 先用掩码 0 预写格式信息：目的是把这些格子标成 reserved，放数据与
  // 施加掩码时都会跳过；最后再用真实掩码的值覆写。
  placeFormat(g, formatBits(0));
  if (version >= 7) placeVersion(g, versionBits(version));
  placeData(g, codewords);
  const chosen = mask >= 0 ? mask : bestMask(g);
  applyMask(g, chosen);
  placeFormat(g, formatBits(chosen));
  const out: QrMatrix = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) row.push(g.get(r, c));
    out.push(row);
  }
  return out;
}

/** 对编码区（非 reserved 的格子）按掩码图案取反；XOR 自逆，施两次即撤销 */
function applyMask(g: Grid, mask: number): void {
  const fn = MASKS[mask];
  for (let r = 0; r < g.size; r++) {
    for (let c = 0; c < g.size; c++) {
      if (!g.reserved(r, c) && fn(r, c)) {
        g.set(r, c, !g.get(r, c));
      }
    }
  }
}

function bestMask(g: Grid): number {
  let best = 0;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    // 评分要带上该掩码自己的格式信息（那 30 来个格子参与 N1/N3 计分），
    // 与常见实现一致；评完恢复成掩码 0 的预写值。
    placeFormat(g, formatBits(m));
    applyMask(g, m);
    const score = penaltyScore(g);
    applyMask(g, m);
    if (score < bestScore) {
      bestScore = score;
      best = m;
    }
  }
  placeFormat(g, formatBits(0));
  return best;
}
