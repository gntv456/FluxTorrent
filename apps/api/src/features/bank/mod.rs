//! 银行（模块键 `bank`）：利率/罚息领域规则、存贷 HTTP、仓储与 worker 日结同源。
//!
//! 2026-12-17 模块化重组（批一）：此前散在 `economy/bank.rs`、`economy_http/{bank,
//! bank_withdraw,loans,loans_apply,loan_repay}.rs`、`repo/bank.rs`。worker 侧
//! `bank_jobs/` 未动（job_catalog_guard 读 jobs/ 目录）。

pub mod domain;
pub mod http;
pub mod repo;
