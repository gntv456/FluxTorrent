//! 候选（模块键 `offers`）：为求种候选挂种 / 候选列表 / 站方提升。
//!
//! 2026-12-18 模块化重组（批三）：H 层从 `content_http/offers.rs` 归位到 `http/`，
//! SQL 从 `repo/offers.rs` 归位到 `repo/`。
//!
//! `content_http/mod.rs` 按裸名挂载（`use offers::*`），旧位置保留 re-export 壳。

pub mod http;
pub mod repo;
