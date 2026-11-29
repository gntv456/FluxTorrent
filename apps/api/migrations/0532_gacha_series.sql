-- 0532_gacha_series.sql — 卡牌系列词表（卡册系列分组的内容源）
--
-- 0228 建卡表时把系列绑定列 series_kind/series_value 预留在 gacha_cards 上，
-- 并注「系列不新建词表，直接绑站点已有维度（section_kinds/site_dict）」。
-- 实测那条路走不通：站点维度是种子质量词（编码/制作组/学段这类），做不了
-- 「主题卡组」词表。系列是抽卡自己的内容词汇，落独立词表 gacha_series；
-- 绑定仍走 0228 预留的两列，不另开并列固定列：
--   series_kind = 'gacha_series'，series_value = gacha_series.id
-- 内容进包纪律（admin-gacha.tsx 头注释同口径）：系列增改与卡绑定改走
-- SQL/内容包，不进管理面板。

CREATE TABLE IF NOT EXISTS gacha_series (
    id        bigserial PRIMARY KEY,
    key       text UNIQUE NOT NULL,
    name      text NOT NULL,
    name_i18n jsonb NOT NULL DEFAULT '{}',
    enabled   bool NOT NULL DEFAULT true,
    sort      int NOT NULL DEFAULT 0
);

-- 种子：首个系列「星轨·启程」，五张样例卡全部收编——卡册侧只渲染有卡的
-- 系列，零绑定词表整段不可见，先给一组可演示的绑定。样例内容是站长可改的
-- 缺省项（同 0228 卡种子口径），后续新系列与绑定走 SQL/内容包。
INSERT INTO gacha_series (key, name, name_i18n, sort) VALUES
('st-departure', '星轨·启程',
 '{"zh-TW":"星軌·啟程","en":"Astral Track: Departure","ja":"星軌・旅立ち"}'::jsonb,
 1)
ON CONFLICT (key) DO NOTHING;

UPDATE gacha_cards
SET series_kind = 'gacha_series',
    series_value = (SELECT id FROM gacha_series WHERE key = 'st-departure')
WHERE key IN ('demo-r', 'demo-sr', 'demo-ssr', 'demo-ur', 'demo-lr')
  AND series_value IS NULL;
