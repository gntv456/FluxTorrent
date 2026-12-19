//! 论坛（模块键 `forums`）：版块 / 主题 / 楼层 / 点赞收藏 / 关注订阅流 /
//! 标签 / 视频内嵌规则 / 悬赏 / 投票 / 抽奖 / 打赏 / 站务与管理。
//!
//! 2026-12-19 模块化重组（批五）：`community_http/` 里路由以 `/forums`
//! 开头的 22 件 + 5 个只被本簇引用的辅助件（embed_video / forum_perm /
//! lottery_draw / post_ctx / post_group）+ 关注订阅两件（follow /
//! follow_read，路由 `/follows`，是论坛订阅流的读侧）→ `http/`。
//!
//! 对外：`community_http/mod.rs` 留 re-export 壳，`mount_community` 按裸名
//! 挂载零改动；`crate::community_http::X` 的旧路径仍然可用。

pub mod http;
