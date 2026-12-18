//! 社交（模块键 `social`）：濒危预警雷达 / 组队契约 / 信誉。
//!
//! 2026-12-18 模块化重组（批二）：`social_http/`（mod.rs 风格目录）整体平移到
//! `http/`——`mod.rs` 一并平移，内部的 `super::endangered::{…}` 引用不变。
//!
//! 对外只有 `http/mod.rs` 的 `use crate::social_http::{6 个 handler 名}`，
//! 旧位置保留 re-export 壳，路由器零改动。

pub mod http;
