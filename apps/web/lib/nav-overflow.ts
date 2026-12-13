/** 顶栏一级菜单的收纳计算（2026-12-13）。
 *
 *  背景：顶栏（≥lg，1024px 起）的一级项平铺、不换行，放不下时会溢出到右侧的
 *  搜索/音量/头像按钮下面——日文、英文的一级项比中文长，1024–1279px 宽度下
 *  末尾的「更多」被搜索按钮盖住、点不到。2026-12-13 实测一级项自然宽度之和：
 *  日文 576px（容器 481px）、英文 541px（容器 454px）、简繁 442px（容器 505px，
 *  放得下，不受影响）。⚠ 别拿 .mainmenu 的 scrollWidth 当这个数：它把绝对定位的
 *  下拉面板也算进去，会虚高（简繁会被误报成缺 23px）。
 *  `.mainmenu` 又不能设 overflow（级联下拉绝对定位在菜单条之外，滚动容器会把它
 *  裁掉）。
 *
 *  做法：从末尾（「更多」之前）逐个把一级项收进「更多」下拉，直到剩下的放得下。
 *  本文件只做算术，不碰 DOM——量宽度在 useNavFold 里。 */

/** 顶栏至少保留的一级项数（不含「更多」）。
 *  再窄也不继续收：全收进「更多」会让顶栏只剩一个词，反而更难找。
 *  lg 断点（1024）下最长的语言收 2 项就放得下，这个下限只是兜底。 */
export const NAV_MIN_KEEP = 2;

/**
 * 需要从末尾收起几个一级项。
 * @param widths   每个一级项的自然宽度，按显示顺序；最后一项是「更多」
 * @param available 容器可用宽度
 * @param gap      一级项之间的间距
 * @param minKeep  至少保留几个（不含「更多」）
 * @returns 0 表示不用收；否则是从末尾收起的个数
 */
export function foldCount(
  widths: number[],
  available: number,
  gap: number,
  minKeep: number = NAV_MIN_KEEP,
): number {
  const n = widths.length;
  // 没有项，或只有「更多」自己：无从收起
  if (n < 2) return 0;
  const total = (count: number) => {
    // 前 count 个 + 最后一项（「更多」）
    let sum = 0;
    for (let i = 0; i < count; i++) sum += widths[i];
    sum += widths[n - 1];
    return sum + gap * count; // count+1 项之间有 count 个间隙
  };
  // 最多可收 = 末尾到 minKeep 为止
  const maxFold = Math.max(0, n - 1 - minKeep);
  for (let k = 0; k <= maxFold; k++) {
    if (total(n - 1 - k) <= available) return k;
  }
  // 收到下限还放不下：收满（剩余的溢出交给调用方按「至少可达」处理）
  return maxFold;
}

/**
 * 把末尾 fold 个一级项挪进「更多」。
 * 被收起的项原样放到「更多」的 children 最前面（保持原顺序），所以
 * 「发布」仍是链接、「保种区 ▾」仍可在「更多」里再展开一级。
 * 树里没有「更多」节点（id === "more"）时不收纳，原样返回。
 */
export function foldNavTree<T extends { id: string; children: T[] }>(
  tree: T[],
  fold: number,
): T[] {
  if (fold <= 0 || tree.length < 2) return tree;
  const more = tree[tree.length - 1];
  if (more.id !== "more") return tree;
  const cut = tree.length - 1 - fold;
  if (cut <= 0) return tree;
  const moved = tree.slice(cut, tree.length - 1);
  return [
    ...tree.slice(0, cut),
    { ...more, children: [...moved, ...more.children] },
  ];
}
