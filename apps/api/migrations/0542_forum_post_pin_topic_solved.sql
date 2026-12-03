-- 0542: 论坛回帖置顶 + 主题已解决标记
-- 需求（2026-12-03）：
--   1) 贴主/管理可置顶某条回帖（单主题互斥：置顶新楼自动取消旧置顶）；
--   2) 已解决的帖子（求助/悬赏类）楼主/版主可标记「已解决」，
--      详情头与列表徽标沿用 notice/sticky 的 MarkBadge 文字徽章口径。
-- posts 是分区表（0001 PARTITION BY RANGE created_at），
-- ALTER TABLE 只落主表，各分区继承——与 0376 forum_mtime 同法。

ALTER TABLE posts ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS solved BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN posts.pinned IS '楼主/版主置顶的回帖（单主题互斥，置顶新楼时应用层清旧）；详情页置顶楼浮出+徽章。';
COMMENT ON COLUMN topics.solved IS '楼主/版主标记的已解决态；详情头「已解决」徽章，列表页可筛选。';
