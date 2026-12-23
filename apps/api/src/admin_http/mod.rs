//! M29 完整管理后台 HTTP 接口（staff 专用）。
//!
//! 覆盖（方案 M29 验收口径的 Dev 版）：种子审核队列（通过/拒绝 + 理由）、
//! 举报处理、用户管理（封禁/解封/等级调整）、审计日志查询、站点运营概览。
//! 敏感操作全部 require_staff + audit 落库（§5.7）。

pub fn mount_admin(scope: actix_web::Scope) -> actix_web::Scope {
    scope
        .service(admin_overview)
        // seedbox 审核（0380）
        .service(seedbox_review_queue)
        .service(mediainfo_mismatches)
        .service(seedbox_review)
        .service(seedbox_revoke)
        .service(review_queue)
        .service(review_decide)
        .service(review_batch)
        // 自动审种执法裁决（0400）：worker 引擎内调，与人审同走 decide_one
        .service(engine_decide)
        // 自动审种管理面（0401）：统计/台账/回放/套用
        .service(ar_stats)
        .service(ar_logs)
        .service(ar_replay)
        .service(ar_apply)
        .service(ar_bulk_restore)
        .service(report_queue)
        .service(report_resolve)
        .service(report_claim)
        .service(report_release)
        .service(user_admin_list)
        .service(user_admin_detail)
        .service(admin_user_fields)
        .service(admin_user_fields_put)
        .service(user_admin_snatches)
        .service(user_grant_medal)
        .service(user_revoke_item)
        .service(admin_voucher_void)
        .service(admin_voucher_list)
        .service(user_medal_redate)
        .service(user_grant_item)
        .service(user_assign_jixiao)
        .service(user_admin_delete)
        .service(user_adjust)
        .service(user_traffic_clear)
        .service(admin_passkey_reveal)
        .service(admin_passkey_reset)
        .service(user_flags)
        .service(user_set_status)
        .service(user_set_class)
        .service(role_list)
        .service(user_role_list)
        .service(user_role_grant)
        .service(user_role_revoke)
        .service(permission_matrix)
        .service(permission_matrix_update)
        .service(user_permission_view)
        .service(user_permission_set)
        .service(audit_query)
        .service(audit_chain_verify)
        .service(staff_panel)
        .service(staff_panel_entries_list)
        .service(staff_panel_entries_add)
        .service(staff_panel_entries_update)
        .service(staff_panel_entries_delete)
        .service(cheaters_scan)
        .service(site_settings_get)
        .service(site_settings_put)
        .service(agent_rules_list)
        .service(agent_rules_add)
        .service(agent_rules_del)
        .service(agent_rules_export)
        .service(agent_rules_import)
        // 0370 M4：一次性邮箱域名库（注册治理第 ④ 道闸）
        .service(email_domains_list)
        .service(email_domains_export)
        .service(email_domains_import)
        // 大清单走文件（multipart 不受 JSON 墙约束，P-638 的续账）
        .service(email_domains_import_file)
        .service(email_domains_delete)
        // 0372 M5：注册答题题库
        .service(reg_quiz_list)
        .service(reg_quiz_add)
        .service(reg_quiz_update)
        .service(reg_quiz_delete)
        .service(reg_quiz_import)
        // 0372 M5：反作弊规则准确率
        .service(cheat_accuracy)
        .service(deny_reasons_list)
        .service(deny_reasons_add)
        .service(deny_reasons_update)
        .service(deny_reasons_delete)
        .service(admin_torrent_list)
        .service(torrent_op_logs)
        .service(admin_spark_logs)
        .service(admin_torrent_buys)
        .service(admin_login_logs)
        .service(forum_admin_list)
        .service(forum_admin_create)
        .service(forum_admin_update)
        .service(forum_admin_delete)
        .service(forum_mod_add)
        .service(forum_mod_remove)
        .service(forum_category_create)
        .service(forum_category_update)
        .service(forum_category_delete)
        .service(forum_category_reorder)
        // 论坛视频内嵌 V1（0189）：embed 规则 CRUD
        .service(embed_rules_list)
        .service(embed_rules_add)
        .service(embed_rules_update)
        .service(embed_rules_delete)
        // 0148 金字幕评选（候选/授金）
        .service(awards_candidates)
        .service(awards_build)
        .service(awards_grant)
        // 0149 认证字幕人（授予/撤销/列表）
        .service(certs_grant)
        .service(certs_revoke)
        .service(certs_list)
}

// 0351：agent_rules 的请求体/校验（含版本区间+优先级），拆文件守 300 行门禁
pub(crate) mod agent_rule_check;
mod agent_rules;
mod audit;
mod cheat_accuracy;
mod cheat_ruleset_admin;
mod deny;
mod email_domains;
// P-638 续账：大清单走 multipart 文件导入（流式解析 + 分批独立事务）
mod email_domains_file;
pub(crate) mod embed_rule_check;
mod embed_rules;
mod forum;
mod forum_check;
mod forum_mods;
pub(crate) mod guard;
mod mediainfo_audit;
mod overview;
mod perms;
mod perms_user;
mod records;
mod reg_quiz_admin;
mod webhook_ops;
pub(crate) use mediainfo_audit::*;
mod seedbox_review;
pub(crate) use seedbox_review::*;
mod reg_quiz_bank;
mod reports;
mod reports_resolve;
mod review;
// 审核台批量裁决（0286）：单条 decide 之外的吞吐口，副作用与 decide 同源
mod review_batch;
// 自动审种执法裁决口（0400）：worker 引擎内调；鉴权=引擎 JWT+内部头
mod review_auto;
// 自动审种·裁决出口（0400 批 2，从 review_auto 拆出）
mod review_auto_decide;
// 自动审种管理面（0401）：stats/logs/replay/apply
mod auto_review_admin;
// 自动审种·管理台动作端点（0400 批 2，从 auto_review_admin 拆出）
mod auto_review_ops;
// 自动审种·预设套用（0400 批 2，从 auto_review_ops 再拆）
mod auto_review_preset;
// F2：services/review_decide.rs（用例层）复用通知实现
pub(crate) mod review_notify;
// 过审副作用（自动促销 + 组订阅）：单条与批量裁决共用；offers 转正也走同一份（0306）
pub(crate) mod review_side_effects;
mod roles;
mod site;
// PUT /admin/settings（旧版单项写，0354 加乐观并发）：从 site.rs 拆出
mod site_put;
mod torrent_ops;
mod torrents;
mod user_del;
mod user_detail;
mod user_fields_admin;
mod user_grant;
mod user_grant_item;
mod user_grant_medal;
mod user_list;
mod user_ops;
mod user_passkey;
mod user_revoke;
mod user_status;
mod user_status_notify;
mod user_traffic_clear;

pub use agent_rules::*;
pub use audit::*;
pub use auto_review_admin::{logs as ar_logs, stats as ar_stats};
pub use auto_review_ops::{
    bulk_restore as ar_bulk_restore, replay as ar_replay,
};
pub use auto_review_preset::apply as ar_apply;
pub use cheat_accuracy::*;
pub use cheat_ruleset_admin::*;
pub use deny::*;
pub use email_domains::*;
pub use email_domains_file::*;
pub use embed_rules::*;
pub use forum::*;
pub use forum_mods::*;
pub use overview::*;
pub use perms::*;
pub use perms_user::*;
pub use records::*;
pub use reg_quiz_admin::*;
pub use reg_quiz_bank::{reg_quiz_delete, reg_quiz_import};
pub use reports::*;
pub use reports_resolve::*;
pub use review::*;
pub use review_auto::*;
pub use review_auto_decide::*;
pub use review_batch::*;
pub use roles::*;
pub use site::*;
pub use site_put::*;
// 字幕后台两件：2026-12-18 模块化重组（批四）归位 features/subtitles，旧路径保留壳
pub use crate::features::subtitles::http::admin_subtitle_awards::*;
pub use crate::features::subtitles::http::admin_subtitle_certs::*;
pub use torrent_ops::*;
pub use torrents::*;
pub use user_del::*;
pub use user_detail::*;
pub use user_fields_admin::*;
pub use user_grant::*;
pub use user_grant_item::*;
pub use user_grant_medal::*;
pub use user_list::*;
pub use user_ops::*;
pub use user_passkey::*;
pub use user_revoke::*;
pub use user_status::*;
pub use user_status_notify::*;
pub use user_traffic_clear::*;
// 券后台读口：2026-12-18 模块化重组（批四）归位 features/vouchers，旧路径保留壳
pub use crate::features::vouchers::http::user_vouchers::*;
pub use webhook_ops::*;
