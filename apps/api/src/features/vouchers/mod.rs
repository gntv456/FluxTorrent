//! 免费券（模块键 `vouchers`）：我的券 / 核销 / 后台按用户查券与作废。
//!
//! 2026-12-18 模块化重组（批四）：H 层三件从 `economy_http/` 与 `admin_http/`
//! 归位到 `http/`。`vouchers` 与 `voucher_use` 是同层兄弟（后者经
//! `super::vouchers::why_unusable` 用前者的判定，`pub(super)` 可见性平移后不变）。
//!
//! 对外：`economy_http/mod.rs` 按裸名挂 `my_vouchers` / `voucher_use`，并 glob 再导出
//! `invite_admin_ttl_days`（管理端直发邀请码的 TTL 口径，被 `features/invites` 用）；
//! `admin_http/mod.rs` glob 再导出后台两件。旧路径都是 re-export 壳，调用方零改动。

pub mod http;
