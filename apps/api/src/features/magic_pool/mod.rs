//! 魔力池（模块键 `magic_pool`）：站免池 / 定向众筹 / 捐赠与捐赠管理。
//!
//! 2026-12-18 模块化重组（批四）：`economy_http/{pool,funding,funding_contribute}.rs`
//! 与 `staff_http/donate*.rs` 三件归位到 `http/`。
//!
//! 对外：`economy_http/mod.rs` 按裸名挂 6 条路由；`http/mod.rs` 经
//! `crate::staff_http::donate_*` 挂 5 条——旧位置都保留 re-export 壳。
//! ⚠ `pool` / `funding*` 用到的 `spend::SpendOutcome`、`ledger::spend_spark_tx`
//! 是经济核心件（不随本模块搬），依赖已显式化为 `crate::economy_http::…`。
//! ⚠ `/pool/honor` 与勋章的 `/me/notice-prefs` 同住 `community_http/notice.rs`，
//! 那份是共享件，不随本模块搬。`funding.rs` 295 行贴门禁顶。

pub mod http;
