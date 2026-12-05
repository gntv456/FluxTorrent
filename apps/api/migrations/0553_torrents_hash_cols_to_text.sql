-- 0553 torrents 哈希三列 character(40) → text（2026-12-05 三阶段 P0-1）
--
-- 背景（主站 pg_stat_statements 实测）：announce 取种查询
--   process_event.rs:36  `WHERE info_hash = $1` … 15.6h 内 368,444 次、
--   均 54ms、19,887s = PG 总执行时间的 31.5%。
-- 根因：三列是 character(40)（bpchar），Rust 侧 `.bind(&ev.hash)` 传
--   String → sqlx 按 text 绑定。bpchar 列与 text 比较没有直接算子，PG
--   把列转型后再比：Filter 写成 `(info_hash)::text = $1`，btree 索引
--   的键是 bpchar，转型后无法走索引 → 两个分支各一次 Seq Scan
--   （23,892 缓冲页 / 60ms）；同一 SQL 用 bpchar 参数实测走
--   torrents_info_hash_key：3 页 / 0.04ms。
-- 同族写法全仓约 74 处（tracker guard_whitelist.rs / piece_cache.rs、
--   api upload.rs / xreport.rs …）。逐个加 `::bpchar` 改动散、以后新增
--   比较点必漏；列改 text 后 String 绑定天然走索引，一次根治。
--
-- 数据面：主站实测 26,693 行全部为 40 位小写 hex（upper=0、len≠40=0），
--   改 text 不改变任何存储值与唯一性；bpchar 的「尾随空格忽略」语义
--   在 hex 数据上无触发面。
--
-- 代价：ALTER TYPE 重写 torrents 表（主站 heap 93MB + toast 32MB）+
--   重建三列上的 3 个索引，AccessExclusive 锁预计 1–3 秒。迁移在 api
--   启动时单事务执行，此时 announce 消费未起（worker 依赖 api healthy），
--   Redis Stream 积压随后追平。
--
-- 过渡索引清理：发版前已在双站在线建过表达式索引
--   idx_torrents_info_hash_text ((info_hash::text)) /
--   idx_torrents_raw_ih_text ((raw_info_hash::text))
-- 作为止血（旧二进制按 text 绑定也能命中）。列改 text 后 `::text` 是空
-- 操作，这两个索引与原索引完全重复，本迁移顺手删掉。

-- 过渡索引先删再改类型：ALTER TYPE 会重写整表并重建所有含这三列的索引，
-- 顺序反过来等于白重建一遍马上要删的两个表达式索引。

DROP INDEX IF EXISTS idx_torrents_info_hash_text;
DROP INDEX IF EXISTS idx_torrents_raw_ih_text;

ALTER TABLE torrents
    ALTER COLUMN info_hash TYPE text,
    ALTER COLUMN raw_info_hash TYPE text,
    ALTER COLUMN pieces_hash TYPE text;
