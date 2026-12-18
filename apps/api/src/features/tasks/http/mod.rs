//! 任务 H 层：tasks（列表）/ task_overview（总览+领取）/ task_records（我的完成记录）/
//! task_shop_buy（商店兑换）+ 其纯逻辑单测 / admin_tasks（后台配置，原 admin_p3_http）。
//!
//! `task_overview` 经 `super::task_records::records` 取数（兄弟引用）；
//! `task_records::records` 是 `pub(super)`（对本地 `http` 可见），平移后不变。

pub mod admin_tasks;
pub mod task_overview;
pub mod task_records;
pub mod task_shop_buy;
#[cfg(test)]
mod task_shop_buy_tests;
pub mod tasks;
