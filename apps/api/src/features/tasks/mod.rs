//! 任务（模块键 `tasks`）：任务列表 / 总览 / 领取 / 任务商店兑换 / 后台任务配置。
//!
//! 2026-12-18 模块化重组（批四）：
//!   · `ops_http/task*.rs` 五件 → `http/`（含 `task_shop_buy_tests.rs`——
//!     `#[cfg(test)]` 纯逻辑单测，普通模块声明随目录走）
//!   · `repo/task_shop.rs` → `repo/`
//!   · `admin_p3_http/tasks.rs` → `http/admin_tasks.rs`（与用户侧 `tasks.rs` 同名，
//!     加 `admin_` 前缀区分；296 行贴门禁顶，搬运未增行）
//!
//! 对外：`ops_http/mod.rs` 私有 glob 挂 4 条路由；`admin_p3_http/mod.rs` glob 后台
//! 四件；`crate::repo::task_shop::*` 被本模块的 `task_shop_buy` 用（改指新路径，
//! `repo/mod.rs` 留壳）。旧路径都是 re-export，路由器零改动。
//! ⚠ 与 worker 的 `task_jobs/*` 共享表，无代码依赖。

pub mod http;
pub mod repo;
