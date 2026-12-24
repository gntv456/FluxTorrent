//! 装扮（模块键 `dressup`）：头像框商店 / 佩戴 / 后台框管理。
//!
//! 2026-12-18 模块化重组（批四）：用户侧 `economy_http/dressup.rs` 与后台
//! `admin_p3_http/frames.rs` 归位到 `http/`。
//!
//! ⚠ `frames.rs` 的 `sanitize_frame_css` / `normalize_frame_image` 是 `pub fn`，
//! 被 core 的 `settings_http/pack_assets.rs` 经 `crate::admin_p3_http::` 调用——
//! `admin_p3_http` 壳保留再导出。
//! ⚠ 五子棋与装扮框曾同住 `http/frames_gomoku.rs`，那份混住文件不随本模块搬
//! （GOMOKU 另行拆分）。

pub(crate) mod avatar_frames;
pub mod http;
