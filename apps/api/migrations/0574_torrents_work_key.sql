-- 0574: torrents.work_key 物化列（作品聚合从「全表表达式扫描」变索引查询）。
--
-- 背景：作品层（/works 列表、/works/{key} 详情、资源页聚合视图）的作品键一直是
-- torrent_http/works_sql.rs 里的 WK 表达式——每次请求对**全表**逐行求值
-- （group_id > imdb > tmdb > douban > 标题归一化），不可走索引。该文件头注
-- 自留了触发条件：「库大到需要时再上物化列（torrents.work_key + 索引）」。
-- 0548 发版时现网实测 works 语句 642k blocks/call、均值 2.6s，就是这条。
--
-- 口径不变：键的优先级与表达式逐字对齐 WK，不新建作品表（作品层不建实体是
-- 既有定调，见 works_sql.rs 头注与 0320/0321 迁移）。
--
-- 为什么用触发器而不是逐写点维护：写 torrents 的入口在册 32 个文件
-- （发种/NP 兼容口/np_import 批量导入/内容包/编辑/改名/挂组/外部 ID 回填…），
-- 其中会动到 name / imdb_id / media_info / group_id 这四个键输入的散落各处。
-- 逐处挂必漏——漏掉的那条路径写出来的种子就永久挂错作品。这与 0453 的判断
-- 同源：「把什么时候该重算留在数据层，不逐个写入口挂钩子」。
--
-- 一把尺：work_key_of() 是唯一的求值点，回填与触发器共用（写成两份迟早分叉）。
-- 幂等：UPDATE 触发器带 WHEN 子句，四个输入列都没变就不重算——peer_counts 等
-- 高频 UPDATE（只动 seeders/leechers）不付正则的代价。

CREATE OR REPLACE FUNCTION work_key_of(
    p_group_id BIGINT,
    p_imdb_id TEXT,
    p_media_info JSONB,
    p_name TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_group_id IS NOT NULL THEN 'g' || p_group_id::text
    WHEN COALESCE(NULLIF(p_imdb_id, ''),
                  NULLIF(p_media_info->>'imdb_id', ''))
         IS NOT NULL THEN 'i' || COALESCE(NULLIF(p_imdb_id, ''),
                  NULLIF(p_media_info->>'imdb_id', ''))
    WHEN NULLIF(p_media_info->>'tmdb_id', '') IS NOT NULL
         THEN 'm' || (p_media_info->>'tmdb_id')
    WHEN NULLIF(p_media_info->>'douban_id', '') IS NOT NULL
         THEN 'd' || (p_media_info->>'douban_id')
    ELSE 'n' || md5(lower(COALESCE(NULLIF(btrim(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                split_part(split_part(p_name, '｜', 1), '|', 1),
                '^\s*(?:[\[\(（【][^\]\)）】]*[\]\)）】]\s*)+', ''),
              '(\s*[\[\(（【][^\]\)）】]*[\]\)）】])+\s*$', ''),
            '[._\s](19|20)[0-9]{2}([._\s].*)?$', '', 'i'),
          '[._\s](2160p|1080p|1080i|720p|480p|WEB[-.]?DL|WEBRip|'
          'BluRay|Blu-ray|REMUX|HDTV|HDRip|DVDRip|UHD|x26[45]|H\.?26[45]|'
          'HEVC|AVC|S[0-9]{2}(E[0-9]{1,3})?)([._\s].*)?$', '', 'i')),
        ''), btrim(split_part(split_part(p_name, '｜', 1), '|', 1)),
        p_name)))
  END
$$;

COMMENT ON FUNCTION work_key_of(BIGINT, TEXT, JSONB, TEXT) IS
  '作品键：g<组> / i<imdb> / m<tmdb> / d<douban> / n<标题md5>；与 works_sql.rs 的 WK 同源';

ALTER TABLE torrents ADD COLUMN IF NOT EXISTS work_key TEXT;

CREATE OR REPLACE FUNCTION trg_torrents_work_key() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.work_key := work_key_of(NEW.group_id, NEW.imdb_id, NEW.media_info, NEW.name);
  RETURN NEW;
END $$;

COMMENT ON FUNCTION trg_torrents_work_key() IS
  'torrents 行写入前按四个键输入重算 work_key（INSERT 无条件；UPDATE 仅输入列变化时）';

DROP TRIGGER IF EXISTS torrents_work_key_ins ON torrents;
CREATE TRIGGER torrents_work_key_ins
  BEFORE INSERT ON torrents
  FOR EACH ROW EXECUTE FUNCTION trg_torrents_work_key();

DROP TRIGGER IF EXISTS torrents_work_key_upd ON torrents;
CREATE TRIGGER torrents_work_key_upd
  BEFORE UPDATE OF group_id, imdb_id, media_info, name ON torrents
  FOR EACH ROW
  WHEN (NEW.group_id  IS DISTINCT FROM OLD.group_id
     OR NEW.imdb_id   IS DISTINCT FROM OLD.imdb_id
     OR NEW.media_info IS DISTINCT FROM OLD.media_info
     OR NEW.name      IS DISTINCT FROM OLD.name)
  EXECUTE FUNCTION trg_torrents_work_key();

-- 存量回填：幂等（重跑结果相同），按主键序分批提交由调用方控制（本迁移一次跑完）
UPDATE torrents
   SET work_key = work_key_of(group_id, imdb_id, media_info, name)
 WHERE work_key IS NULL;

CREATE INDEX IF NOT EXISTS idx_torrents_work_key
  ON torrents (work_key) WHERE work_key IS NOT NULL;
