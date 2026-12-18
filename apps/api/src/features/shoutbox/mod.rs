//! 聊天室（模块键 `shoutbox`）：消息列表 / 发送 / 撤回 / 清空。
//!
//! 2026-12-18 模块化重组（批四）：`community_http/shoutbox.rs` 归位到 `http/`。
//!
//! 对外：`community_http/mod.rs` 的 `pub use shoutbox::*` 与
//! `openapi_http/open_api.rs` 的 6 个 `crate::community_http::shoutbox_*` 限定路径
//! ——旧位置保留 re-export 壳。
//! ⚠ 机器人指令（`/shoutbox/bot*`）在 `community_http/leak_bot.rs`，那份文件同时
//! 装着 staff 泄露bot，是共享件，不随本模块搬。

pub mod http;
