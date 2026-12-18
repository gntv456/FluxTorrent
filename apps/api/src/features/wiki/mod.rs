//! 知识库（模块键 `wiki`）：公共页 / 管理页 / 修订历史 / 正文校验。
//!
//! 2026-12-18 模块化重组（批三）：`staff_http/wiki*.rs` 四件归位到 `http/`
//! （`wiki_validate` 是私有模块，仅 `wiki.rs` 用；`wiki_revisions` 用
//! `super::wiki::require_wiki_manage`——兄弟引用，平移后不变）。
//!
//! 对外只有 `http/mod.rs` 的 8 个 `crate::staff_http::wiki_*` 限定路径挂载，
//! 旧位置保留 re-export 壳，路由器零改动。

pub mod http;
