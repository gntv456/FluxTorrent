//! 勋章（模块键 `medals`）：前台勋章墙/购买/赠送 + 后台稀有度/授予 + 领域 + 仓储。
//!
//! 2026-12-17 模块化重组（批一）：此前前台在 `community_http/medal*.rs`、后台在
//! `admin_p3_http/medal*.rs`、领域在 `domain/medal/`、仓储在 `repo/medal_auto.rs`——
//! 一个功能四个顶层目录。
//!
//! ⚠ `domain/` 被 worker 以跨 crate `#[path]` include（`jobs/medal_achv`）。

pub mod domain;
pub mod http;
pub mod repo;
