-- 0568_gacha_series_xiyou_key.sql — 西游系列的 key 与实际卡数对齐
--
-- 0536 首发时西游是 60 张，系列词表的 key 起名 'xiyou-60'；0538 扩到 108 张、
-- 0539 再补 48 张（061~108），但词表里的 key 一直没跟着改——系列名是
-- 「西游·取经路」，key 却仍写着 60，是内容与标识对不上的历史账。
--
-- 改名安全：卡与系列的绑定走 gacha_cards.series_value = gacha_series.id
-- （0532 设计），没有任何表/外键/代码把 key 当标识用——后端只在
-- GET /gacha/series 的返回体里原样下发（repo/gacha_series.rs），前端零硬编码
-- 引用。key 仅是给站长在 SQL/内容包里引用用的稳定串。
--
-- 幂等与站点差异：只按旧 key 定位（不假设 id，各站 id 不同），并要求新 key
-- 尚未被占用——重跑、没上西游卡的站（百灵：UPDATE 0）、站点已自行改名的
-- 三种情况都无害。

UPDATE gacha_series
   SET key = 'xiyou-108'
 WHERE key = 'xiyou-60'
   AND NOT EXISTS (SELECT 1 FROM gacha_series WHERE key = 'xiyou-108');
