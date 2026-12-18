//! Web Push 订阅端点 + 加密投递后端——**re-export 壳**。
//!
//! 2026-12-18 模块化重组（批二）：实现已整体平移到
//! `features/push/http.rs` + `features/push/http/`。本文件只保留旧路径的再导出：
//!   · `mount_push` —— `community_http/routes.rs` 挂载
//!   · `crypto::{deliver, vapid_from_env, PushResult}` —— `main.rs` 的近终期投递
//!     与 `push_notify.rs` 的 H&R 预警投递直接引用（`pub(crate)` 可见性原样保持）
//! `endpoint` 只被模块自身的 `http/crypto.rs` 用（平移后走新位置），不再从这里导出。
//! 新代码请直接引用 `crate::features::push`。

pub(crate) use crate::features::push::http::crypto;
pub use crate::features::push::http::mount_push;
