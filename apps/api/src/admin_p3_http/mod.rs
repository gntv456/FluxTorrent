//! 第八轮 P3：管理套件（参考站后台逐页深挖对照报告落地）。
//! 按域拆分（300 行门禁）：见各子模块头注释。
//! 种子批量工作台 / 标签字典 / H&R 总览 / 邀请·改名·修改记录 /
//! 道具 CRUD / 用户批量操作 / Section 多维 / 任务配置 / Tracker URL / 后台运维。
//!
//! 2026-12-17 模块化重组（批一）：签到、勋章、绩效考核三组已归位
//! `features/{attendance,medals,jixiao}/http/`——本目录按「第几批加的」命名，
//! 不是领域；旧路径保留 re-export 壳，mount.rs 的裸名挂载零改动。
//! 批二（12-18）：邀请管理页归位 `features/invites/http/admin_invites.rs`。

mod auto_rules;
mod ai; // 管理端 AI 助手（2027-01-01 路 B）：POST /admin/ai/run
mod ban_ip;
mod broadcast;
mod bulk_notify;
mod bulk_traffic;
mod classes_admin;
mod contests;
mod fun_polls;
mod promo_effect;
mod torrent_batch_tags;
// 等级门槛影响预览（classes_admin 的只读姊妹端点，300 行门禁拆出）
mod category_flags;
mod classes_preview;
mod funnel;
mod grants;
pub(crate) mod hr;
mod increment_bulk;
mod increment_grant;
mod increment_grant_item;
mod increment_stock;
mod increment_targets;
mod iyuu_health;
pub(crate) mod meta;
mod mount;
mod ops;
mod ops_jobs;
mod ops_stats;
/// `pub(crate)`：任务配置页（`features/tasks/http/admin_tasks.rs`）用它的
/// `validate_fail_penalty`——2026-12-18 模块化重组（批四）后那是另一个模块。
pub(crate) mod penalty_menu;
mod promo_kinds;
mod promo_tiers;
mod rename_logs;
mod roles;
mod section_dict;
mod section_dict_cache;
mod section_kinds;
mod section_kinds_del;
mod section_public;
mod sections;
mod shop;
mod shop_orders_admin;
mod tags;
mod templates;
mod torrent_batch;
mod tracker_urls;
mod update_check;
mod user_props;
mod user_rename;
mod users_batch;

// ---- 已归位 features/ 的模块：旧路径保留为 re-export 壳（mount.rs 裸名不变）----
pub use crate::features::attendance::http::attendance::*;
pub use crate::features::invites::http::admin_invites::*;
pub use crate::features::jixiao::http::jixiao_members::*;
pub use crate::features::jixiao::http::jixiao_ops::*;
pub use crate::features::jixiao::http::jixiao_reads::*;
pub use crate::features::jixiao::http::jixiao_types::*;
pub use crate::features::medals::http::medal_rarities::*;
pub use crate::features::medals::http::medal_users::*;
pub use crate::features::medals::http::medals::*;
// ---- 仍住在本目录的模块 ----
pub use ai::*;
pub use auto_rules::*;
pub use ban_ip::*;
pub use broadcast::*;
pub use category_flags::*;
pub use classes_admin::*;
pub use classes_preview::*;
pub use contests::*;
// 考核/装扮框后台页：批四（12-18）归位 features/{exams,dressup}，旧路径保留壳
pub use crate::features::dressup::http::frames::*;
pub use crate::features::exams::http::exam_users::*;
pub use fun_polls::*;
pub use funnel::*;
pub use grants::*;
pub use hr::*;
pub use increment_bulk::*;
pub use iyuu_health::*;
pub use meta::*;
pub use mount::*;
pub use ops::*;
pub use ops_jobs::*;
pub use ops_stats::*;
pub use promo_effect::*;
pub use promo_kinds::*;
pub use promo_tiers::*;
pub use rename_logs::*;
pub use roles::*;
pub use section_dict::*;
pub(crate) use section_dict_cache::invalidate_section_dict_cache;
pub use section_kinds::*;
pub use section_kinds_del::*;
pub use section_public::*;
pub use sections::*;
pub use shop::*;
pub use shop_orders_admin::*;
pub use tags::*;
// 任务配置后台页：批四（12-18）归位 features/tasks/http/admin_tasks.rs，旧路径保留壳
pub use crate::features::tasks::http::admin_tasks::*;
pub use templates::*;
pub use torrent_batch::*;
pub use tracker_urls::*;
pub use update_check::*;
pub use user_props::*;
pub use user_rename::*;
pub use users_batch::*;
/// 后台字典类枚举白名单校验（与库里的 CHECK 约束同源）。
///
/// 库里有一堆 `col = ANY (ARRAY[...])` 的 CHECK 约束（tasks.kind、
/// tasks.period、tag_dict.kind、ads.position…）。约束只在**落库那一刻**
/// 才炸 ⇒ 没在 API 层先拦的话，管理员填错一个词收到的就是「内部错误」
/// 500，看不出是自己填错还是站点坏了。集中一个校验口，各处复用。
pub(crate) fn check_enum(
    field: &str,
    value: Option<&str>,
    allowed: &[&str],
) -> crate::errors::DomainResult<()> {
    if let Some(v) = value {
        if !allowed.contains(&v) {
            return Err(crate::errors::DomainError::Validation(format!(
                "{field} 只能是 {}",
                allowed.join(" / ")
            )));
        }
    }
    Ok(())
}
