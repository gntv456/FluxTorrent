//! 功能模块目录（2026-12-17 模块化重组）：按 `modules.rs` 的模块键各归一处，
//! 一个 feature = `domain/` + `http/` + `repo/`（+ 特有子目录）。
//!
//! 为什么：此前按「什么时候加的」分目录（`admin_p2_http` / `admin_p3_http` /
//! `gaps_http`），一个功能散在 4–7 个顶层目录，没有任何一处能回答
//! 「X 的逻辑在哪」。搬运是纯 `git mv`，旧路径全部保留 re-export 壳。
//!
//! 批次：映射表与执行器见 `scripts/features_map.json` / `features_move.mjs`。
//! 批一 = attendance / bank / medals / shop / gacha / jixiao（6 个示范模块）。
//! 批二 = invites / push / social（目录型整体平移的 3 个纯归属模块）。
//! 批三 = friends / offers / requests / wiki（4 个无共享文件的模块，归巢方式各异）。
//! 批四 = vouchers / resurrections / shoutbox / dressup / tasks / exams /
//! subtitles / magic_pool（8 个可直接搬的模块，各有可见性或跨层前置条件）。
//! 批五 = forums（community_http 的论坛簇 29 件，按路由前缀 /forums 归位）。

pub mod attendance;
pub mod bank;
pub mod dressup;
pub mod exams;
pub mod forums;
pub mod friends;
pub mod gacha;
pub mod invites;
pub mod jixiao;
pub mod magic_pool;
pub mod medals;
pub mod offers;
pub mod push;
pub mod requests;
pub mod resurrections;
pub mod shop;
pub mod shoutbox;
pub mod social;
pub mod subtitles;
pub mod tasks;
pub mod vouchers;
pub mod wiki;
