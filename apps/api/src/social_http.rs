//! 社交层 HTTP（M15）——**re-export 壳**。
//!
//! 2026-12-18 模块化重组（批二）：实现已整体平移到
//! `features/social/http/`（mod.rs 风格目录，`mod.rs` 一并平移）。本文件只保留
//! 旧路径的再导出——路由器（`http/mod.rs`）按
//! `use crate::social_http::{…}` 引入 6 个 handler 名挂载，零改动。
//! 新代码请直接引用 `crate::features::social`。

pub use crate::features::social::http::{
    endangered_list, team_create, team_join, team_leave, team_list, team_mine,
};
