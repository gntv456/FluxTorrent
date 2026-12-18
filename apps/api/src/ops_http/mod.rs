//! M21 绩效考核 + M22 任务中心 + M19 保种区前台 HTTP 接口。
//! 按域拆分（300 行门禁）：绩效考核在 jixiao.rs，任务中心在 tasks.rs，
//! 考核考试在 exams.rs，保种/插件总览/复活在 preserve.rs；挂载留在此。
//!
//! 2026-12-18 模块化重组（批四）：任务 → `features/tasks`、复活 →
//! `features/resurrections`、考核考试 → `features/exams`。本模块只留挂载用的
//! `use`，裸名不变。（绩效考核的 jixiao* 五件是批一遗漏，另行归位。）

mod jixiao;
mod jixiao_claim;
mod jixiao_claim_helpers;
pub(crate) mod jixiao_compute;
mod jixiao_me_row;
mod onboarding;
mod preserve;

use crate::features::exams::http::exams::*;
pub use jixiao::*;
use jixiao_claim::*;
pub use onboarding::*;
use preserve::*;
use crate::features::resurrections::http::*;
use crate::features::tasks::http::task_overview::*;
use crate::features::tasks::http::task_shop_buy::*;
use crate::features::tasks::http::tasks::*;

pub fn mount_ops(scope: actix_web::Scope) -> actix_web::Scope {
    scope
        // M21 绩效考核
        .service(jixiao_types)
        .service(jixiao_me)
        .service(jixiao_claim)
        .service(jixiao_my)
        // M22 任务中心
        .service(task_list)
        .service(task_overview)
        .service(task_claim)
        .service(task_shop_buy)
        // 考核引擎（0093）：我的考核进度（含当前值 vs 目标）
        .service(my_exams)
        // M19 保种区
        .service(preserve_list)
        .service(preserve_claim)
        // 复活任务（0073，U3D Graveyard 口径）
        .service(resurrection_list)
        .service(resurrection_claim)
        .service(resurrection_my)
        // M28 插件
        .service(plugins_overview)
        // C4 新手运营双模板（0226）
        .service(onboarding_status)
        .service(onboarding_apply)
}
