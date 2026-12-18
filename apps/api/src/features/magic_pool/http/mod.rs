//! 魔力池 H 层：pool（站免池）/ funding + funding_contribute（定向众筹）/
//! donate + donate_admin + donate_notify（捐赠，原 staff_http）。

pub mod donate;
pub mod donate_admin;
pub mod donate_notify;
pub mod funding;
pub mod funding_contribute;
pub mod pool;
