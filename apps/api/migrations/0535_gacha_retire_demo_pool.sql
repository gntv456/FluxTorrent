-- 0535_gacha_retire_demo_pool.sql — 下架常驻样例池（demo-standard）
--
-- 样例池是 0228 的演示内容（5 张样例卡），水浒限定池上线后已完成历史使命。
-- 玩家实测（2026-11-30）在常驻池抽出 miss 演出空白壳，误以为卡牌系统故障
-- ——样例池不该继续对玩家开放。
-- 下架走 enabled 闸（机制既有）：banners 列表即从卡池目录消失，
-- load_pool 对 draw/rates 直接 404（`WHERE id = $1 AND enabled`）。
-- 卡池行与 5 张样例卡保留：卡册图鉴仍显示（卡与池解耦），已有券可改抽
-- 水浒池；站长后续想复活改回 enabled=true 即可，无数据删除。

UPDATE gacha_banners
SET enabled = false
WHERE key = 'demo-standard' AND enabled;
