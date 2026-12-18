//! staffpanel 管理工具（同类站 faqmanage/modrules/catmanage 等复刻）。
//! 按域拆分（300 行门禁）：见各子模块头注释。

// ============ staffpanel 管理工具（同类站 faqmanage/modrules/catmanage/bans/massmail 口径） ============

mod bans;
mod categories_admin;
mod content;
mod custom_pages;
mod custom_pages_public;
mod emailbans;
mod help_docs;
mod ipcheck;
mod massmail;
mod pack_applies;
mod pack_apply;
mod pack_core;
mod pack_modes;
mod pack_save;
mod pack_snapshot;
mod pack_tags;
mod pack_terms;
mod pack_types;
mod profile_bits;
mod promo;
mod promo_intent;
mod promo_intent_approve;
mod promo_intent_list;
mod promo_set;
mod rules_cats;
mod site;
mod site_db;
mod sitetype;
mod stats;
mod terms;
mod terms_gov;
mod users_ops;
mod warned;

/// setup 向导复用站型物化链路（pack_core）：跨 crate 边界的引用别名。
/// setup_http 属 http 域，不在此 pub use 展开避免路由符号污染。
pub(crate) mod setup_bridge {
    pub(crate) type PackRef = super::sitetype::SiteTypePack;
    pub(crate) use super::pack_core::apply_pack_full;
}

pub use bans::*;
pub use categories_admin::*;
pub use content::*;
pub use custom_pages::*;
pub use custom_pages_public::*;
// 捐赠三件：批四（12-18）归位 features/magic_pool，旧路径保留壳
// （http/mod.rs 经 crate::staff_http::donate_* 挂 5 条）
pub use crate::features::magic_pool::http::donate::*;
pub use crate::features::magic_pool::http::donate_admin::*;
pub use crate::features::magic_pool::http::donate_notify::*;
pub use emailbans::*;
pub use help_docs::*;
pub use ipcheck::*;
pub use massmail::*;
pub use pack_applies::*;
pub use pack_apply::*;
pub use pack_save::*;
pub use promo_intent::*;
pub use promo_intent_approve::*;
pub use promo_intent_list::*;
pub use promo_set::*;
pub use rules_cats::*;
pub use site::*;
pub use site_db::*;
pub use sitetype::*;
pub use stats::*;
pub use terms::*;
pub use terms_gov::*;
pub use users_ops::*;
pub use warned::*;
// 知识库：2026-12-18 模块化重组（批三）归位 features/wiki，旧路径保留 re-export
pub use crate::features::wiki::http::wiki::*;
pub use crate::features::wiki::http::wiki_public::*;
pub use crate::features::wiki::http::wiki_revisions::*;
