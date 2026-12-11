// 商品可否按数量叠加购买（后端 apps/api/src/domain/shop/mod.rs
// stackable_allowed 的同口径）：此前前端三处各写一遍 `config.stackable === true`，
// 抽卡券放开数量后两端会漂——后端放行、前端不渲染数量控件，又回到「一次只能
// 买一份」。改规则时两端一起动。
//
// `config.stackable` 缺省不可叠加是对的：装扮 / 头衔这类唯一性道具重复买 =
// 花钱买空气。但抽卡券是消耗品，`kind` 为 gacha_ticket 时一律按可叠加处理。
export function stackableAllowed(
  kind: string | null | undefined,
  stackable: boolean | null | undefined,
): boolean {
  return kind === "gacha_ticket" || stackable === true;
}
