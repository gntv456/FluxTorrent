//! 免费券 H 层：vouchers.rs（我的券 + 可用性判定）/ voucher_use.rs（核销）/
//! user_vouchers.rs（后台按用户查券、作废；原 admin_http/user_vouchers.rs）。

pub mod user_vouchers;
pub mod voucher_use;
pub mod vouchers;
