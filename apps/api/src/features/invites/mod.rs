//! 邀请（模块键 `invites`）：发放 / 兑换 / 撤销 / 邀请概览 / 受邀列表 / 邮件邀请。
//!
//! 2026-12-18 模块化重组（批二）：`invite_http.rs` + `invite_http/` 目录型模块
//! 整体平移——根文件落 `http.rs`、子文件落 `http/`（两者必须同名，根文件里的
//! `mod email;` 才找得到 `http/email.rs`）。内部 `super::` 全部指向模块自身，
//! 平移后零改动。
//!
//! 对外只有 `http/mod.rs` 的 7 个 `crate::invite_http::*_handler` 限定路径挂载，
//! 旧位置保留 re-export 壳，路由器零改动。

pub mod http;
