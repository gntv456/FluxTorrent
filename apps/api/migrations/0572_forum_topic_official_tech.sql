-- 0572_forum_topic_official_tech.sql — 主题「官窑」「技术贴」标记
--
-- 背景（2026-12-14）：主题的标记此前只有 公告(notice) / 置顶(sticky) / 精华(digest) /
-- 已解决(solved) 四种，都是 topics 上的布尔列。运营需要再两种可由版主设置的
-- 标签胶囊：
--   · official  官窑——官方出品的资源/内容帖；
--   · tech      技术贴——教程/排查/经验类帖子。
-- 与既有四列同一套机制：manage 接口写、详情与两个列表查询读、前端渲染成
-- 标题后的标签胶囊。两列都**版主专属**（不像 solved 楼主也可标）。
--
-- 幂等：ADD COLUMN IF NOT EXISTS，重跑无副作用。
-- topics 不是分区表，ALTER 直接落表。

ALTER TABLE topics ADD COLUMN IF NOT EXISTS official BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS tech BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN topics.official IS '官窑（0572）：版主标记，详情/列表标题后「官窑」标签胶囊。';
COMMENT ON COLUMN topics.tech IS '技术贴（0572）：版主标记，详情/列表标题后「技术贴」标签胶囊。';
