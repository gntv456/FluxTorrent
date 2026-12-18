//! 求种（模块键 `requests`）：发布求种 / 列表 / 出价 / 应征创建。
//!
//! 2026-12-18 模块化重组（批三）：`content_http/requests.rs` + `requests/` 目录型
//! 模块整体平移——根文件落 `http.rs`、子文件落 `http/`（两者同名，根文件里的
//! `mod bid; mod create;` 才找得到 `http/bid.rs`）。
//!
//! ⚠ 根文件 295 行贴 300 行门禁顶：搬运没有往里加任何一行，头注写在
//! 旧位置壳（`content_http/requests.rs`）与本 mod.rs 里。

pub mod http;
