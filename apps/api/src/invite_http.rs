//! 邀请 HTTP（M07）——**re-export 壳**。
//!
//! 2026-12-18 模块化重组（批二）：实现已整体平移到
//! `features/invites/http.rs` + `features/invites/http/`。本文件只保留旧路径的
//! 再导出——路由器（`http/mod.rs`）按 `crate::invite_http::*_handler`
//! 限定路径挂载，零改动。新代码请直接引用 `crate::features::invites`。
//!
//! 只再导出**外部真的经旧路径引用**的 7 个 handler；`invite_quota_limit` 只被
//! 模块自身的 `http/status.rs` 用（平移后走新位置），不再从这里导出。

pub use crate::features::invites::http::{
    email_invite_handler, invites_status_handler, issue_invite_handler,
    list_invitees_handler, list_invites_handler, redeem_invite_handler,
    revoke_invite_handler,
};
