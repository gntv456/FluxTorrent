//! 推送（模块键 `push`）：Web Push 订阅管理端点 + 加密投递后端。
//!
//! 2026-12-18 模块化重组（批二）：`push_http.rs` + `push_http/` 目录型模块
//! 整体平移——根文件落 `http.rs`、子文件落 `http/`。
//!
//! ⚠ `http::crypto` 是 `pub(crate)`：worker 周期扫描的近终期投递
//! （`main.rs`）与 H&R 预警投递（`push_notify.rs`）直接引用它——依赖方向是
//! 调用方 → 本模块，单向；旧位置壳用 `pub(crate) use` 再导出，调用方零改动。

pub mod http;
