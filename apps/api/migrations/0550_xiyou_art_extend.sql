-- 0550_xiyou_art_extend.sql — 西游·取经路 扩展 48 张卡面原画回填（图床外链）
--
-- 回填 0539 扩展种子新增的 xiyou-061 … xiyou-108；口径同 0537：
-- art_asset 存 t3.pixhost.to 缩略图直链（原图只留 pixhost-map.json）。
-- 上传记录与 show/th/原图直链留档 design/gacha/xiyou-60/pixhost-map.json。
-- 幂等：重复执行仅把同一外链写回，不改动卡牌其他字段。

BEGIN;

UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589131_xiyou-061.png' WHERE key = 'xiyou-061';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589149_xiyou-062.png' WHERE key = 'xiyou-062';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589183_xiyou-063.png' WHERE key = 'xiyou-063';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589199_xiyou-064.png' WHERE key = 'xiyou-064';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589212_xiyou-065.png' WHERE key = 'xiyou-065';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589319_xiyou-066.png' WHERE key = 'xiyou-066';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589351_xiyou-067.png' WHERE key = 'xiyou-067';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589380_xiyou-068.png' WHERE key = 'xiyou-068';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589396_xiyou-069.png' WHERE key = 'xiyou-069';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589418_xiyou-070.png' WHERE key = 'xiyou-070';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589438_xiyou-071.png' WHERE key = 'xiyou-071';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589489_xiyou-072.png' WHERE key = 'xiyou-072';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589529_xiyou-073.png' WHERE key = 'xiyou-073';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589555_xiyou-074.png' WHERE key = 'xiyou-074';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589581_xiyou-075.png' WHERE key = 'xiyou-075';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589603_xiyou-076.png' WHERE key = 'xiyou-076';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589629_xiyou-077.png' WHERE key = 'xiyou-077';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589666_xiyou-078.png' WHERE key = 'xiyou-078';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589713_xiyou-079.png' WHERE key = 'xiyou-079';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589757_xiyou-080.png' WHERE key = 'xiyou-080';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589770_xiyou-081.png' WHERE key = 'xiyou-081';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589778_xiyou-082.png' WHERE key = 'xiyou-082';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589794_xiyou-083.png' WHERE key = 'xiyou-083';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589818_xiyou-084.png' WHERE key = 'xiyou-084';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589839_xiyou-085.png' WHERE key = 'xiyou-085';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589868_xiyou-086.png' WHERE key = 'xiyou-086';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589913_xiyou-087.png' WHERE key = 'xiyou-087';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589939_xiyou-088.png' WHERE key = 'xiyou-088';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822589980_xiyou-089.png' WHERE key = 'xiyou-089';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590015_xiyou-090.png' WHERE key = 'xiyou-090';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590030_xiyou-091.png' WHERE key = 'xiyou-091';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590051_xiyou-092.png' WHERE key = 'xiyou-092';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590064_xiyou-093.png' WHERE key = 'xiyou-093';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590079_xiyou-094.png' WHERE key = 'xiyou-094';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590094_xiyou-095.png' WHERE key = 'xiyou-095';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590115_xiyou-096.png' WHERE key = 'xiyou-096';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590198_xiyou-097.png' WHERE key = 'xiyou-097';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590223_xiyou-098.png' WHERE key = 'xiyou-098';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590245_xiyou-099.png' WHERE key = 'xiyou-099';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590264_xiyou-100.png' WHERE key = 'xiyou-100';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590287_xiyou-101.png' WHERE key = 'xiyou-101';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590306_xiyou-102.png' WHERE key = 'xiyou-102';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590319_xiyou-103.png' WHERE key = 'xiyou-103';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590331_xiyou-104.png' WHERE key = 'xiyou-104';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590357_xiyou-105.png' WHERE key = 'xiyou-105';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590384_xiyou-106.png' WHERE key = 'xiyou-106';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590404_xiyou-107.png' WHERE key = 'xiyou-107';
UPDATE gacha_cards SET art_asset = 'https://t3.pixhost.to/thumbs/7740/822590428_xiyou-108.png' WHERE key = 'xiyou-108';

COMMIT;
