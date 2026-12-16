//! 认证与用户自助（M01）：注册/登录/登出、me 系列、公开主页、抓取列表、设置。
//! 从 http.rs 机械外移（审查路线图第 4 周「拆上帝文件」第四段）。
//! 鉴权设施本体（require_auth/client_ip/UserStatusCache/throttle/ip_banned）
//! 仍留在 http.rs（全仓共用）。
//! 按域拆分（300 行门禁）：注册 register.rs / 登录 login.rs / 登出 logout.rs /
//! me 基础面 me.rs（perms/me/logins）/ me 安全面 me_security.rs（passkey/密码）/
//! 公开主页 profile.rs + user_torrentlist.rs / me 总览与设置 me_settings.rs + me_settings_kv.rs。

mod email_policy;
mod email_verify;
mod login;
mod login_event;
mod login_origin;
mod welcome_pm;
pub(crate) use login_origin::origin_matches;
mod login_types;
mod logout;
mod me;
mod me_badges;
mod me_history;
mod me_rename;
mod me_security;
mod me_sessions;
mod me_settings;
mod me_settings_kv;
mod me_title;
mod passkey;
mod passkey_login;
mod passkey_login_gates;
mod passkey_reg;
mod passkey_util;
mod profile;
mod profile_changes;
mod profile_helpers;
mod profile_privacy;
mod profile_stats;
mod profile_types;
mod register;
pub(crate) mod register_fields_store;
pub(crate) mod register_gates;
mod register_mode;
mod user_fields;
mod user_fields_crud;
mod user_fields_def;
mod user_torrentlist;
mod users_list;

pub use email_policy::*;
pub use email_verify::*;
pub use login::*;
pub use logout::*;
pub use me::*;
pub use me_badges::*;
pub use me_history::*;
pub use me_rename::*;
pub use me_security::*;
pub use me_sessions::*;
pub use me_settings::*;
pub use me_settings_kv::*;
pub use me_title::*;
pub use passkey::*;
pub use passkey_login::*;
pub use passkey_reg::*;
pub use profile::*;
pub use profile_changes::*;
pub use profile_stats::*;
pub use register::*;
pub use register_mode::*;
pub use user_fields::*;
pub use user_fields_crud::*;
pub use user_torrentlist::*;
pub use users_list::*;
