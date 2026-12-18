//! 好友（模块键 `friends`）：申请 / 列表 / 接受·拒绝·拉黑操作。
//!
//! 2026-12-18 模块化重组（批三）：H 层两件从 `community_http/` 归位到 `http/`，
//! SQL 从 `repo/community/friends.rs` 归位到 `repo/friends.rs`。
//!
//! handler 全是 `pub(crate)`，只被 `community_http/mod.rs` 挂载（旧路径保留
//! re-export 壳，含 `friend_action as friend_action_op` 别名）。
//! `actor_name` 仍取自 core 的 `repo::community::actor`（社区域共享件，不随本模块搬）。

pub mod http;
pub mod repo;
