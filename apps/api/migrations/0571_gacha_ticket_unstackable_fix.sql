-- 0571_gacha_ticket_unstackable_fix.sql — 抽卡券不再限制购买数量
--
-- 背景：商店 SKU 的「可否叠加购买」由 config.stackable 决定，缺省 false。这个
-- 缺省对装扮 / 头衔这类唯一性道具是对的（重复买 = 花钱买空气），但抽卡券是
-- 消耗品。线上「抽卡券 · 十连包」的 stackable 配成了 false，于是每次只能买
-- 1 包——想买 50 张要下单 5 次。
--
-- 本迁移把所有在售抽卡券 SKU 的 stackable 置为 true。购买校验（后端
-- domain::shop::stackable_allowed）与数量控件显隐（前端 lib/domain/shop-stackable）
-- 同步改为 kind=gacha_ticket 一律按可叠加处理，所以此后即便新券 SKU 漏配
-- stackable 也不会再限购；本迁移是让存量数据与规则一致的补数据。
--
-- 范围：只动 kind=gacha_ticket 且 stackable 不是 true 的行；不动价格、qty、
-- stock_quota。幂等：重跑 UPDATE 0。
-- 站点差异：不假设 id（主站 30/31、百灵无抽卡），按 kind 定位。

UPDATE shop_items
   SET config = jsonb_set(config, '{stackable}', 'true'::jsonb)
 WHERE kind = 'gacha_ticket'
   AND NOT COALESCE((config->>'stackable')::boolean, false);
