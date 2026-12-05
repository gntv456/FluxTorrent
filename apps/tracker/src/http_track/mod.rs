//! HTTP tracker 域模块（从 main.rs 按域拆出）。

pub(crate) mod agent_ver;
pub(crate) mod ann_ban;
pub(crate) mod announce;
// 2026-12-05 二阶段 S6：老客户端 announce 兼容性 fixture（模块体全
// #[cfg(test)]，仅测试构建编译——五款主流客户端真实 query 固化锁行为）
#[cfg(test)]
mod compat_fixtures;
pub(crate) mod emit;
pub(crate) mod gate;
pub(crate) mod guard;
pub(crate) mod guard_miss;
pub(crate) mod guard_refresh;
mod guard_sql;
pub(crate) mod guard_store;
pub(crate) mod guard_whitelist;
pub(crate) mod helpers;
pub(crate) mod ip_trust;
pub(crate) mod limits;
pub(crate) mod metrics;
pub(crate) mod params;
pub(crate) mod probe_cfg;
pub(crate) mod ratio_gate;
pub(crate) mod reply;
pub(crate) mod scrape;
pub(crate) mod xreport_in;

pub(crate) use announce::*;
pub(crate) use emit::*;
pub(crate) use helpers::*;
pub(crate) use metrics::*;
pub(crate) use scrape::*;
