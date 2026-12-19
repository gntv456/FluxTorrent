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
//! 层内兄弟引用沿用原样：多数文件 `use super::*;` 取兄弟符号（forum_access /
//! notify_user / check_banned_words / post_context / lottery_draw_core…），
//! 所以本模块对每个子模块做 glob re-export，把这些名字留在层内作用域——
//! 与搬运前 `community_http/mod.rs` 的做法逐字一致，被搬文件零改动。
//! 29 个子模块之间无同名 pub 项（2026-12-19 搬运时核对），glob 不歧义。
//!
//! 对外：`community_http/mod.rs` 经 re-export 壳取裸名挂路由；
//! `openapi_http` 直接引用 `lottery_draw`（旧路径
//! `crate::community_http::lottery_draw` 仍可解析）。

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

pub use bounty::*;
pub use embed_rules::*;
pub use embed_video::*;
pub use feed::*;
pub use follow::*;
pub use follow_read::*;
pub use forum_perm::*;
pub use forum_util::*;
pub use forums::*;
pub use forums_boards::*;
pub use forums_mine::*;
pub use forums_side::*;
pub use interact::*;
pub use like::*;
pub use lottery::*;
pub use lottery_draw::*;
pub use lottery_verify::*;
pub use post_ctx::*;
pub use post_edit::*;
pub use post_group::*;
pub use post_pin::*;
pub use post_read::*;
pub use post_topic_delete::*;
pub use post_write::*;
pub use tip::*;
pub use topic::*;
pub use topic_admin::*;
pub use topic_create::*;
pub use topic_title_edit::*;
