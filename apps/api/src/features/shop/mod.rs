//! 商店（模块键 `shop`）：商品列表/购买/效果/赠礼 HTTP + 定价领域 + 仓储。
//!
//! 2026-12-17 模块化重组（批一）：此前散在 `economy_http/shop*.rs`、
//! `domain/shop/`（未动，被 3 处限定路径引用）、`repo/shop.rs`。
//! 道具效果链本体在 `crates/flux-shared/src/lib.rs`（worker 同用），未动。

pub mod http;
pub mod repo;
