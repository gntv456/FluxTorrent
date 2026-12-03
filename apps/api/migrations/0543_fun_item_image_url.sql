-- 0543: 趣味盒发布支持图片链接
-- 需求（2026-12-03）：趣味盒此前只能发文字；发布/编辑 API 增 image_url
-- 可选字段（http/https 外链，不落站内存储），列表渲染为标题下方的预览图。
-- 空串规范化为 NULL（渲染侧只判 NULL，不判空串双态）。

ALTER TABLE fun_items ADD COLUMN IF NOT EXISTS image_url TEXT;

COMMENT ON COLUMN fun_items.image_url IS '可选配图外链（http/https，发布/编辑口校验协议白名单）；NULL=无图。';
