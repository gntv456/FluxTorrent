//! 经济系统 HTTP 接口（M11 商店/流水/银行 + M12 签到 + M13 站免池）。
//! 按域拆分（300 行门禁）：火花账本管线（spend/earn 四入口）在 ledger.rs，
//! 免费券在 vouchers.rs，站免池在 pool.rs，装扮中心在 dressup.rs，
//! 对账+Torznab 在 recon.rs，定向众筹在 funding.rs。
//!
//! 2026-12-17 模块化重组（批一）：银行 → `features/bank`、签到 →
//! `features/attendance`、商店 → `features/shop`。本模块保留它们的 **re-export
//! 壳**——路由按裸名挂载（`.service(bank_deposit)`），引用方的
//! `crate::economy_http::bank::*` 等限定路径全部零改动。
//! 批四（12-18）：免费券 → `features/vouchers`、站免池+定向众筹 →
//! `features/magic_pool`、装扮 → `features/dressup`，同样只留壳。

/// 经济路由（挂载进主 /api/v1 scope，单 scope 避免遮蔽）

pub fn mount_economy(scope: actix_web::Scope) -> actix_web::Scope {
    scope
        .service(shop_items)
        .service(shop_buy)
        .service(my_spark)
        .service(my_ledger)
        .service(my_ledger_manifest)
        .service(ledger_roots)
        .service(my_orders)
        .service(bank_deposit)
        .service(bank_withdraw)
        .service(bank_list)
        .service(bank_overview)
        .service(bank_status_alias)
        .service(demand_deposit)
        .service(demand_withdraw)
        .service(loan_apply)
        .service(loan_repay)
        .service(loan_history)
        .service(bank_interest_records)
        .service(checkin)
        .service(checkin_status)
        .service(checkin_calendar)
        .service(pool_status)
        .service(pool_donate)
        .service(dressup_list)
        .service(dressup_wear)
        .service(my_vouchers)
        .service(voucher_use)
        .service(spark_flow_report)
        .service(torznab_caps)
        .service(torznab_search)
        .service(fundings_list)
        .service(funding_create)
        .service(funding_contribute)
        .service(funding_my)
        .service(admin_fundings_list)
        .service(admin_funding_cancel)
        // C5 经济反通胀运营面板（0226）
        .service(economy_dashboard)
        // 0499 契约运营视图（体检二轮 B1：admin 此前零读口）
        .service(contract_stats::contract_stats)
}

mod clawback;
mod contract_stats;
mod dashboard;
// 2026-12-17：账本两件对 crate 可见——银行/签到/商店归位 features/ 后，
// 它们经 crate::economy_http::{spend,ledger} 跨 feature 取用（原是同父兄弟，
// 私有即可见；跨模块后须 pub(crate)）。对外语义不变：仍只在本 crate 内。
pub(crate) mod ledger;
mod my_orders;
mod my_spark;
pub(crate) mod recon;
mod seeding_est;
mod seeding_public;
mod spark_ledger_http;
mod spark_merkle_http;
mod spark_tiers;
pub(crate) mod spend;
mod torznab_fmt;

// ---- 已归位到 features/ 的模块：旧路径保留为 re-export 壳 ----
pub use crate::features::attendance::http::checkin::*;
pub use crate::features::bank::http::bank::*;
pub use crate::features::bank::http::bank_withdraw::*;
pub use crate::features::bank::http::loan_repay::*;
pub use crate::features::bank::http::loans::*;
pub use crate::features::bank::http::loans_apply::*;
pub use crate::features::dressup::http::dressup::*;
pub use crate::features::magic_pool::http::funding::*;
pub use crate::features::magic_pool::http::funding_contribute::*;
pub use crate::features::magic_pool::http::pool::*;
pub use crate::features::shop::http::shop::*;
pub use crate::features::shop::http::shop_list::*;
pub use crate::features::vouchers::http::voucher_use::*;
pub use crate::features::vouchers::http::vouchers::*;
// ---- 仍住在本目录的模块 ----
pub use dashboard::*;
pub use ledger::*;
pub use my_orders::*;
pub use my_spark::*;
pub use recon::*;
pub use seeding_public::*;
// 娱乐屋奖品的「使用」侧复用商店生效链：一件物品能干什么，只在这一个地方实现。
// 三个 config 取值器同属「一把尺」：商店购买与管理端发放必须读同一组键，
// 各读各的会让某一张 SKU 在某一侧静默空转（0291 实测 A1）。
pub(crate) use crate::features::shop::http::shop_effects::{
    apply_item_effect, credit_gb, has_effect, spark_amount, voucher_kind,
};
pub use clawback::*;
pub use spark_ledger_http::*;
pub use spark_merkle_http::*;
pub use spend::*;
