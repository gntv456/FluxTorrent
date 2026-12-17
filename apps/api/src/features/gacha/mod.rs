//! 抽卡（模块键 `gacha`）：卡池/抽奖/合成 HTTP、概率数学、仓储。
//!
//! 2026-12-17 模块化重组（批一）：`gacha_http/` 目录型模块整体平移到 `http/`
//! （内部 mod 声明零改动）；`gacha_math/` 平移到 `math/`（与 TS 侧
//! `packages/gacha-math` 1:1 镜像，`scripts/gacha_math_guard.mjs` 读 vectors.json）。
//!
//! ⚠ `http::shards` 是 `pub(crate)`，被签到（`features/attendance`）的发奖路径引用
//! ——这是两个 feature 之间真实存在的依赖，保留。

pub mod http;
pub mod math;
pub mod repo;
