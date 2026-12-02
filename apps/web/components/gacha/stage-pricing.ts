/**
 * 十连价单源（2026-12-01 后端审计配套）。
 *
 * 后端 `pool::bundle_cost` 取 `min(ten_cost, 单抽×10)`：站长若把打包价
 * 误配得比「单抽×10」还贵，服务端仍按单抽总额扣。前端四处展示（按钮、
 * 演出页成本行、再来一次、促销文案）各写一遍 `banner.tenCost ?? tc*10`
 * 就会在这种误配下显示出一个服务端根本不会收的价，故收口到这里。
 */
import type { StageBanner } from "@/components/gacha/stage-types";

export function tenPrice(b: StageBanner | null | undefined): number {
  const tc = b?.ticketCost ?? 25;
  return Math.min(b?.tenCost ?? tc * 10, tc * 10);
}
