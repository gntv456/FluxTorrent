-- 0556_audiobook_newznab_3030.sql — 有声书归回 3030(Audio/Audiobook)，单曲归到 3010(Audio/MP3)
--
-- 背景：Newznab 标准树的 Audio 组（torznab 规范镜像的 newznab API 文档）是
--   3010 Audio/MP3 · 3020 Audio/Video · 3030 Audio/Audiobook · 3040 Audio/Lossless。
--   0455 把 3020 记成 Audio/AudioBook、3030 记成 Audio/MP3，据此把综合站/电子书包的
--   「有声书」从 3030 挪到 3020 —— 实际是挪进了 Audio/Video。cat_map.rs 的名字表
--   同源记反，同批改正（3010/3020/3030 三个名字）。
-- 连带：3030 归有声书后，音乐/无损包的「单曲」不能再占 3030（否则 caps 里单曲叫
--   Audio/Audiobook），一并归到 3010。
--
-- 幂等：只动仍是旧号的载荷条目与已物化行，站长手工改过的不覆盖。
-- 不动：7011 / 7050（有声书站自用的非标准号）不在标准树内。

BEGIN;

-- 包载荷：逐条改 newznab_id，数组顺序与其余字段不动
UPDATE site_type_packs pk
   SET categories = (
     SELECT jsonb_agg(
              CASE
                WHEN c->>'key' IN ('general_audiobook', 'ebook_audio')
                     AND c->>'newznab_id' = '3020'
                  THEN jsonb_set(c, '{newznab_id}', '3030'::jsonb)
                WHEN c->>'key' IN ('music_single', 'lossless_single')
                     AND c->>'newznab_id' = '3030'
                  THEN jsonb_set(c, '{newznab_id}', '3010'::jsonb)
                ELSE c
              END
              ORDER BY ord)
       FROM jsonb_array_elements(pk.categories) WITH ORDINALITY AS t(c, ord))
 WHERE pk.code IN ('general', 'ebook', 'music', 'lossless')
   AND EXISTS (
     SELECT 1 FROM jsonb_array_elements(pk.categories) c
      WHERE (c->>'key' IN ('general_audiobook', 'ebook_audio')
             AND c->>'newznab_id' = '3020')
         OR (c->>'key' IN ('music_single', 'lossless_single')
             AND c->>'newznab_id' = '3030'));

-- 已物化的分类行同步（只动仍是旧号的）
UPDATE categories
   SET newznab_id = CASE
         WHEN key IN ('general_audiobook', 'ebook_audio') THEN 3030
         WHEN key IN ('music_single', 'lossless_single') THEN 3010
       END
 WHERE (key IN ('general_audiobook', 'ebook_audio') AND newznab_id = 3020)
    OR (key IN ('music_single', 'lossless_single') AND newznab_id = 3030);

COMMIT;
