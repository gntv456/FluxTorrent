//! 绩效考核（模块键 `jixiao`）：后台考核管理面。
//!
//! 2026-12-17 模块化重组（批一）：`admin_p3_http/jixiao_*.rs` 按批次目录归位。
//! ⚠ H&R（`domain/hr`、`domain/hr_warn`、`admin_p3_http/hr.rs`）是执法域、被 worker
//! 三处 `#[path]` 共享，**不属于** jixiao，留在 core。

pub mod http;
