//! 考核（模块键 `exams`）：我的考试 / 后台豁免·恢复·吊销 + 考核多阶段状态机。
//!
//! 2026-12-18 模块化重组（批四）：H 层 `ops_http/exams.rs`、`admin_p3_http/exam_users.rs`
//! 归位到 `http/`；`domain/exam/mod.rs` 归位到 `domain/`。
//!
//! ⚠ `domain/mod.rs` 是**转发壳**：两个 `#[path]` 反向指 worker 的
//! `worker/src/task_jobs/exam_fair/` 源文件——状态机的真身在 worker，api 侧把它
//! include 进来编译只为保证两侧判定逐位一致（并跑它的测试）。api crate 内没有
//! 任何代码消费者。搬了一层之后两个 `#[path]` 的 `../` 各加一层。

pub mod domain;
pub mod http;
