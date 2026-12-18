//! 死种复活（模块键 `resurrections`）：列表 / 领取 / 我的复活。
//!
//! 2026-12-18 模块化重组（批四）：`ops_http/resurrections.rs` + `resurrections/`
//! 目录型模块整体平移——根文件落 `http.rs`、子文件落 `http/`（两者同名，
//! 根里的 `mod res_list_sql;` 才找得到 `http/res_list_sql.rs`）。
//!
//! 对外只有 `ops_http/mod.rs` 的私有 glob（挂 3 条路由），旧位置保留 re-export。
//! ⚠ 与 `features/social`（组队以复活任务为任务体）有**表级耦合**（同写
//! `resurrections` 表），无代码依赖。

pub mod http;
