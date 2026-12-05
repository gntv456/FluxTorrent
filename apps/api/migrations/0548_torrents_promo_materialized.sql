-- 0548 促销合成档位物化列（2026-12-04 性能巡检 P2-11/P3-17 合流）
--
-- 背景（生产实测）：browse/works/compat 三消费点各自内联 promotions
-- EXISTS/LATERAL 合成子查询（apps/api/src/torrents/promo.rs agg()），
-- 是全站块读之王——works 语句 642k blocks/call、均值 2.6s；browse 主
-- 查询 20k blocks/call。promotions 存活行 2.2 万（preserve_free 每小时
-- 续期轮换），每行种子查询都要扫一遍。
--
-- 方案：torrents.promo_kind text + promo_until timestamptz 物化列。
--   * 写入钩子＝expire_promotions（worker 60s 主循环已有，唯一改全表
--     促销状态的收口点），每轮对「合成档≠物化值」的行批量回填。
--   * preserve 短券续期轮换由同一钩子覆盖（它在 promote 侧先写表、
--     钩子 60s 内追平；角标允许 ≤60s 陈旧——与 Redis TTL 同量级）。
--   * 读侧三消费点改读列（promo.rs 提供 col_select() 碎片，语句零 LATERAL）。
--   * 促销手工增删（promo_set/interact 等 12 个写入点）不回填——钩子
--     60s 追平，容忍窗一致。
--
-- 存量回填：按 promo.rs 同一份聚合内核（EFFECTIVE_LABEL 档位表与
-- UP/DOWN_FACTOR 千分位值受控复制——改 Rust 常量须同步本段）。

ALTER TABLE torrents ADD COLUMN IF NOT EXISTS promo_kind text;
ALTER TABLE torrents ADD COLUMN IF NOT EXISTS promo_until timestamptz;

COMMENT ON COLUMN torrents.promo_kind IS
  '促销合成档位（物化；worker expire_promotions 60s 钩子回填，源=promotions 全局+单种）';
COMMENT ON COLUMN torrents.promo_until IS
  '合成档下一次改变时刻（min(ends_at)；NULL=无促销）';

-- 存量回填（一次性；与 Rust EFFECTIVE_LABEL 档位表同构）
WITH x AS (
    SELECT t.id,
           max(CASE p.kind::text WHEN 'x2' THEN 2 WHEN 'x2free' THEN 2
                                 WHEN 'x2half' THEN 2 ELSE 1 END) AS mu,
           min(CASE p.kind::text WHEN 'free' THEN 0 WHEN 'x2free' THEN 0
                                 WHEN 'half' THEN 5 WHEN 'x2half' THEN 5
                                 WHEN 'p30' THEN 3 ELSE 10 END) AS du,
           min(p.ends_at) AS ends_at
    FROM torrents t
    JOIN promotions p ON p.starts_at <= now() AND p.ends_at > now()
         AND (p.torrent_id = t.id OR (p.torrent_id IS NULL AND (
              p.scope = 'global'
              OR (p.scope = 'official' AND t.official_tag)
              OR (p.scope = 'non_official' AND NOT t.official_tag)
              OR (p.scope = 'category' AND t.category_id = p.category_id))))
    GROUP BY t.id
)
UPDATE torrents t SET
    promo_kind = CASE WHEN x.mu > 1 OR x.du < 10 THEN
        CASE WHEN x.du = 0 AND x.mu = 2 THEN 'x2free'
             WHEN x.du = 0 THEN 'free'
             WHEN x.du = 5 AND x.mu = 2 THEN 'x2half'
             WHEN x.du = 5 THEN 'half'
             WHEN x.du = 3 THEN 'p30'
             WHEN x.mu = 2 THEN 'x2' END
        ELSE NULL END,
    promo_until = CASE WHEN x.mu > 1 OR x.du < 10 THEN x.ends_at ELSE NULL END
FROM x
WHERE t.id = x.id
  AND (t.promo_kind, t.promo_until) IS DISTINCT FROM
      (CASE WHEN x.mu > 1 OR x.du < 10 THEN
        CASE WHEN x.du = 0 AND x.mu = 2 THEN 'x2free'
             WHEN x.du = 0 THEN 'free'
             WHEN x.du = 5 AND x.mu = 2 THEN 'x2half'
             WHEN x.du = 5 THEN 'half'
             WHEN x.du = 3 THEN 'p30'
             WHEN x.mu = 2 THEN 'x2' END
        ELSE NULL END,
       CASE WHEN x.mu > 1 OR x.du < 10 THEN x.ends_at ELSE NULL END);

-- 列表筛选索引：promo 筛选列化后可走（部分索引只盖有促销行，体积小）
CREATE INDEX IF NOT EXISTS idx_torrents_promo_kind
    ON torrents (promo_kind) WHERE promo_kind IS NOT NULL;
