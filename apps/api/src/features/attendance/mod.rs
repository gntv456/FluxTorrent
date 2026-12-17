//! 签到（模块键 `attendance`）：领域计算 / HTTP / 仓储归一处。
//!
//! 2026-12-17 模块化重组（批一）：此前散在 4 个顶层目录——
//! `economy_checkin.rs`（根）、`economy_http/checkin*`、
//! `admin_p3_http/attendance.rs`、`http/home_attendance.rs`、
//! `repo/attendance.rs`——写 attendance 表的入口分布在 admin_p3_http /
//! gaps_http / economy_http / admin_http 四处，没有一处能回答
//! 「签到的逻辑在哪」。本目录就是答案。
//!
//! 旧路径全部保留为 re-export 壳（见各父 mod.rs），引用方零改动。

pub mod domain;
pub mod http;
pub mod repo;

/// 首页「累计签到」块的取数（原 `http/home_attendance.rs`，被首页装配引用）。
pub mod home_attendance;
