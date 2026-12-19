//! 论坛 H 层。按域一文件（300 行门禁）：
//!   版块与列表  forums / forums_boards / forums_side / forums_mine
//!   主题与楼层  topic / topic_create / topic_admin / topic_title_edit /
//!               post_write / post_edit / post_pin / post_read /
//!               post_topic_delete / post_ctx / post_group
//!   互动        like / interact（投票）/ tip / bounty
//!   抽奖        lottery / lottery_draw / lottery_verify
//!   关注订阅    follow / follow_read / feed
//!   辅助        forum_perm / forum_util / embed_rules / embed_video
//!
//! 层内依赖（子模块经 `use super::*;` 取兄弟符号，所以提供方要在本模块
//! 做 glob）。2026-12-19 按实际取用逐个核对，只有下面 6 个提供方：
//!   forum_perm    → forum_access / strip_markdown
//!   forum_util    → notify_user / check_banned_words
//!   embed_video   → check_video_count
//!   post_ctx      → post_context
//!   post_group    → post_group（楼层分组）
//!   lottery_draw  → lottery_draw_core
//! 其余子模块之间没有层内依赖，不做 glob——多余的 glob 既是编译器的
//! `unused import`，也会把「谁依赖谁」搅成一团。
//!
//! 这 6 个 glob 的可见性是 `pub(super)`（只给本层用）：被取用的函数都是
//! `pub(crate)`，对外由 `community_http/mod.rs` 逐个 glob 挂路由，不经这里。
//! 编译器把「只被 `use super::*` 的子模块取用、本模块不直接用」的 glob 记作
//! `unused_imports`——这是该模式的固有读数，按模块整体豁免并写明理由。
//!
//! 对外：`community_http/mod.rs` 经 re-export 壳取裸名挂路由（它那边按
//! 需要逐个 glob，不依赖本模块的 re-export）；`openapi_http` 直接引用
//! `lottery_draw`（旧路径 `crate::community_http::lottery_draw` 仍可解析）。

pub mod bounty;
pub mod embed_rules;
pub mod embed_video;
pub mod feed;
pub mod follow;
pub mod follow_read;
pub mod forum_perm;
pub mod forum_util;
pub mod forums;
pub mod forums_boards;
pub mod forums_mine;
pub mod forums_side;
pub mod interact;
pub mod like;
pub mod lottery;
pub mod lottery_draw;
pub mod lottery_verify;
pub mod post_ctx;
pub mod post_edit;
pub mod post_group;
pub mod post_pin;
pub mod post_read;
pub mod post_topic_delete;
pub mod post_write;
pub mod tip;
pub mod topic;
pub mod topic_admin;
pub mod topic_create;
pub mod topic_title_edit;

#[allow(unused_imports)]
pub(super) use embed_video::*;
#[allow(unused_imports)]
pub(super) use forum_perm::*;
#[allow(unused_imports)]
pub(super) use forum_util::*;
#[allow(unused_imports)]
pub(super) use lottery_draw::*;
#[allow(unused_imports)]
pub(super) use post_ctx::*;
#[allow(unused_imports)]
pub(super) use post_group::*;
