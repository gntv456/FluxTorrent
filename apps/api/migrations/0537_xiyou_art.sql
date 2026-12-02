-- 0537_xiyou_art.sql — 西游·取经路 60 神魔卡面原画回填（图床外链）
--
-- 卡面原画托管于 pixhost 图床，art_asset 存 t3.pixhost.to 缩略图直链
-- （约 260KB/张；原图 4MB+/张只留映射表，卡册整页 60 张不吃 250MB）；
-- 上传记录与 show/th/原图直链留档 design/gacha/xiyou-60/pixhost-map.json。
-- 与 0536 卡牌种子一一对应（key 即 xiyou-001 … xiyou-060）。
-- 幂等：重复执行仅把同一外链写回，不改动卡牌其他字段。

BEGIN;

UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012072_xiyou-001.png' WHERE key = 'xiyou-001';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012099_xiyou-002.png' WHERE key = 'xiyou-002';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012133_xiyou-003.png' WHERE key = 'xiyou-003';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012158_xiyou-004.png' WHERE key = 'xiyou-004';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012183_xiyou-005.png' WHERE key = 'xiyou-005';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012223_xiyou-006.png' WHERE key = 'xiyou-006';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012397_xiyou-007.png' WHERE key = 'xiyou-007';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012440_xiyou-008.png' WHERE key = 'xiyou-008';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012475_xiyou-009.png' WHERE key = 'xiyou-009';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012512_xiyou-010.png' WHERE key = 'xiyou-010';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012544_xiyou-011.png' WHERE key = 'xiyou-011';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012616_xiyou-012.png' WHERE key = 'xiyou-012';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012746_xiyou-013.png' WHERE key = 'xiyou-013';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012775_xiyou-014.png' WHERE key = 'xiyou-014';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012816_xiyou-015.png' WHERE key = 'xiyou-015';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012866_xiyou-016.png' WHERE key = 'xiyou-016';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012916_xiyou-017.png' WHERE key = 'xiyou-017';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818012963_xiyou-018.png' WHERE key = 'xiyou-018';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013018_xiyou-019.png' WHERE key = 'xiyou-019';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013046_xiyou-020.png' WHERE key = 'xiyou-020';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013087_xiyou-021.png' WHERE key = 'xiyou-021';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013131_xiyou-022.png' WHERE key = 'xiyou-022';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013178_xiyou-023.png' WHERE key = 'xiyou-023';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013232_xiyou-024.png' WHERE key = 'xiyou-024';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013262_xiyou-025.png' WHERE key = 'xiyou-025';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013294_xiyou-026.png' WHERE key = 'xiyou-026';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013418_xiyou-027.png' WHERE key = 'xiyou-027';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013521_xiyou-028.png' WHERE key = 'xiyou-028';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013587_xiyou-029.png' WHERE key = 'xiyou-029';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013632_xiyou-030.png' WHERE key = 'xiyou-030';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013687_xiyou-031.png' WHERE key = 'xiyou-031';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013744_xiyou-032.png' WHERE key = 'xiyou-032';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013804_xiyou-033.png' WHERE key = 'xiyou-033';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013845_xiyou-034.png' WHERE key = 'xiyou-034';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013899_xiyou-035.png' WHERE key = 'xiyou-035';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818013964_xiyou-036.png' WHERE key = 'xiyou-036';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014038_xiyou-037.png' WHERE key = 'xiyou-037';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014094_xiyou-038.png' WHERE key = 'xiyou-038';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014132_xiyou-039.png' WHERE key = 'xiyou-039';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014174_xiyou-040.png' WHERE key = 'xiyou-040';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014205_xiyou-041.png' WHERE key = 'xiyou-041';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014224_xiyou-042.png' WHERE key = 'xiyou-042';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014254_xiyou-043.png' WHERE key = 'xiyou-043';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014339_xiyou-044.png' WHERE key = 'xiyou-044';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014380_xiyou-045.png' WHERE key = 'xiyou-045';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014412_xiyou-046.png' WHERE key = 'xiyou-046';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014456_xiyou-047.png' WHERE key = 'xiyou-047';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014490_xiyou-048.png' WHERE key = 'xiyou-048';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014535_xiyou-049.png' WHERE key = 'xiyou-049';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014578_xiyou-050.png' WHERE key = 'xiyou-050';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014634_xiyou-051.png' WHERE key = 'xiyou-051';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014684_xiyou-052.png' WHERE key = 'xiyou-052';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014707_xiyou-053.png' WHERE key = 'xiyou-053';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014745_xiyou-054.png' WHERE key = 'xiyou-054';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014786_xiyou-055.png' WHERE key = 'xiyou-055';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014810_xiyou-056.png' WHERE key = 'xiyou-056';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014842_xiyou-057.png' WHERE key = 'xiyou-057';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014869_xiyou-058.png' WHERE key = 'xiyou-058';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818014996_xiyou-059.png' WHERE key = 'xiyou-059';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7570/818015035_xiyou-060.png' WHERE key = 'xiyou-060';

COMMIT;
