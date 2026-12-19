/** 顶栏站名的「全显 / 收成站标」判定（2026-12-19）。算术在本文件，量宽在
 *  lib/hooks/use-brand-collapse.ts。
 *
 *  为什么需要：文字放大后顶栏总宽不够时，站名（truncate）会被截成
 *  「FluxTor…」这种残样——6 视口 × 5 档字号实测 9 格如此，200%@1024 整个
 *  截没。Apple HIG 的做法是文字放大时品牌让位给图标：要么整词显示，要么
 *  只留站标。CSS 表达不了「放得下整词吗」（媒体查询没有字号维度，容器
 *  查询又不能查自己的内容），所以和菜单折叠一样用一把量尺。
 *
 *  判定用的三个量都不随站名显隐而变，所以不会振荡：
 *   - fixed   ：顶栏里除「站名 Link」和「菜单槽」之外的一切（右侧按钮组、
 *               内边距、gap）实际占的宽
 *   - menuMin ：菜单槽的保底宽（theme-tide.css 的 .mainmenu-slot）
 *   - brandFull：站名 Link 整词显示时的自然宽（图标 + gap + 站名）
 *  站名整词显示 ⇔ bar ≥ fixed + menuMin + brandFull。 */
export function brandFits(
  bar: number,
  fixed: number,
  menuMin: number,
  brandFull: number,
): boolean {
  if (![bar, fixed, menuMin, brandFull].every(Number.isFinite)) return true;
  return bar - fixed - menuMin >= brandFull;
}
