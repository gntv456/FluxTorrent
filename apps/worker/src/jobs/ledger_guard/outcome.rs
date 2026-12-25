//! 计账守卫结论（自 ledger_guard.rs 拆出，主文件守 300 行门禁）。
//! 字段化替代 10 元组：调用方按名取，可读性优先。

/// 计账守卫结论。
pub(crate) struct GuardOutcome {
    /// 写库锚点（近零重置时允许下调，其余只进不退）
    pub(crate) anchor_up: i64,
    pub(crate) anchor_down: i64,
    /// 本次认可了 up/down 侧的重置（SQL 侧 GREATEST 要据此让路）
    pub(crate) reset_up: bool,
    pub(crate) reset_down: bool,
    /// 本次认可了近零重置（upsert 侧据此置 reset_last_at = now，做 24h 频次窗游标）
    pub(crate) reset_accepted: bool,
    /// 本笔可入账量（已过速率钳 + 终身上限）
    pub(crate) credit_up: i64,
    pub(crate) credit_down: i64,
    /// 因超上限被扣留的量（留痕用）
    pub(crate) held_up: i64,
    pub(crate) held_down: i64,
    /// 真实秒数（不按 secs_cap 封顶）+ 独立的配置告警线：留痕折算用，
    /// 「被入账额度扣留」≠「超物理速率」，见 `super::alarm::should_note_speed`。
    pub(crate) real_secs: i64,
    pub(crate) alarm_bps: i64,
    /// 此前是否已有基线（首报无基线，首报留痕不记作弊）
    pub(crate) had_baseline: bool,
    /// 客户端上报的原始累计上传/下载（未裁剪，仅供留痕描述）
    pub(crate) raw_up: i64,
    pub(crate) raw_down: i64,
    /// 下载侧物理量：本笔 credited 与历史 credited 的较大值
    pub(crate) phys_down: i64,
    /// 稳定汇报次数（snatches.total_announces，INT4）：ghost 成熟期门槛原料
    pub(crate) announce_count: i32,
}
