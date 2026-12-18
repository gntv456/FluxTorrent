//! 字幕（模块键 `subtitles`）：上传 / 列表 / 下载 / 详情 / 投票 / 举报 /
//! 字幕请求全流程 / 评选看板 + 后台评选补跑与证书。
//!
//! 2026-12-18 模块化重组（批四）：`content_http/subtitles*.rs` 十四件与
//! `admin_http/subtitle_{awards,certs}.rs` 归位到 `http/`。后台两件加 `admin_` 前缀
//! （与用户侧的 `subtitles_awards.rs` 只差单复数）。
//!
//! 对外：`content_http/mod.rs` 私有 glob 挂 20 条路由；`admin_http/mod.rs` glob 后台两件。
//! ⚠ `content_http/mod.rs` 保留 `pub async fn subtitles_awards_build` 包装
//! （admin 手动补跑与 worker 共用的 crate 出口），只把它指向的模块路径换到新位置。
//! ⚠ `subtitles_requests.rs` 298 行贴门禁顶，搬运未增行。
//! ⚠ 与 worker 的 `jobs/subtitle_flow.rs` / `subtitle_cert.rs` 共享表，无代码依赖。

pub mod http;
