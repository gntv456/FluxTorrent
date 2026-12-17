/**
 * QR 掩码惩罚评分（ISO/IEC 18004 四条规则），纯函数。
 *
 * 输入是扁平的深色位数组（行优先，size×size），只读。权重：
 * N1=3 N2=3 N3=40 N4=10。评分口径与 node-qrcode 1.5.4 逐项核对。
 */

/** 被评分的矩阵：深色位数组 + 边长 */
export interface PenaltyGrid {
  readonly size: number;
  readonly dark: Uint8Array;
}

/** N1：行/列上连续 ≥5 个同色模块（每段 3 分，超出 5 的每个再加 1） */
function penaltyN1(g: PenaltyGrid): number {
  const n = g.size;
  let points = 0;
  for (let r = 0; r < n; r++) {
    let runCol = 0;
    let runRow = 0;
    let lastCol = -1;
    let lastRow = -1;
    for (let c = 0; c < n; c++) {
      const col = g.dark[r * n + c];
      const row = g.dark[c * n + r];
      if (col === lastCol) runCol++;
      else {
        if (runCol >= 5) points += 3 + (runCol - 5);
        lastCol = col;
        runCol = 1;
      }
      if (row === lastRow) runRow++;
      else {
        if (runRow >= 5) points += 3 + (runRow - 5);
        lastRow = row;
        runRow = 1;
      }
    }
    if (runCol >= 5) points += 3 + (runCol - 5);
    if (runRow >= 5) points += 3 + (runRow - 5);
  }
  return points;
}

/** N2：2×2 全同色块，每个 3 分 */
function penaltyN2(g: PenaltyGrid): number {
  const n = g.size;
  let points = 0;
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const k = r * n + c;
      const sum =
        g.dark[k] + g.dark[k + 1] + g.dark[k + n] + g.dark[k + n + 1];
      if (sum === 0 || sum === 4) points++;
    }
  }
  return points * 3;
}

/** N3：行/列出现 1011101 且一侧带 4 个浅色（11 位窗口 0x5D0 / 0x05D） */
function penaltyN3(g: PenaltyGrid): number {
  const n = g.size;
  let points = 0;
  for (let r = 0; r < n; r++) {
    let bitsCol = 0;
    let bitsRow = 0;
    for (let c = 0; c < n; c++) {
      bitsCol = ((bitsCol << 1) & 0x7ff) | g.dark[r * n + c];
      if (c >= 10 && (bitsCol === 0x5d0 || bitsCol === 0x05d)) points++;
      bitsRow = ((bitsRow << 1) & 0x7ff) | g.dark[c * n + r];
      if (c >= 10 && (bitsRow === 0x5d0 || bitsRow === 0x05d)) points++;
    }
  }
  return points * 40;
}

/** N4：深色占比偏离 50% 的程度（每 5% 一档，每档 10 分） */
function penaltyN4(g: PenaltyGrid): number {
  let dark = 0;
  const total = g.size * g.size;
  for (let k = 0; k < total; k++) dark += g.dark[k];
  const k = Math.abs(Math.ceil((dark * 100) / total / 5) - 10);
  return k * 10;
}

/** 四条规则合计，分数越低越好 */
export function penaltyScore(g: PenaltyGrid): number {
  return penaltyN1(g) + penaltyN2(g) + penaltyN3(g) + penaltyN4(g);
}
