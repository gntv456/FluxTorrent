//! 抽卡写端口共用的幂等原语（从 craft.rs / draw.rs 抽出，2026-12-01 审计）。
//!
//! 为什么必须有唯一一处实现：三处写口（draw / 分解兑换升级）各自拼幂等键，
//! 只要有一处口径不同，就会出现「A 用过的键让 B 命中 A 的流水」——
//!   - `gacha_ticket_ledger.idempotency_key` / `gacha_shard_ledger`
//!     是**全局** UNIQUE，不带 uid 前缀 → 用户 B 复用 A 的键被当成重放，
//!     返回 `replayed:true` 但 `rows:[]`，前端显示「抽卡成功却 0 张卡」；
//!   - `gacha_draws` 的 `UNIQUE(idempotency_key, seq)` 同样没有用户维度
//!     → 即使流水已加前缀，留痕插入照样撞唯一键 500。
//! 另一条纪律：原始键必须在拼前缀**之前**校验长度，否则空键会被前缀
//! 「救活」成合法长度（旧 craft 实测 `"gacha:dis:1:"` 长度 12 直接通过）。

use crate::errors::{DomainError, DomainResult};

/// 校验用户提交的原始幂等键（8~120 字符）。
pub(super) fn check_idem(raw: &str) -> DomainResult<&str> {
    let t = raw.trim();
    if t.len() < 8 || t.len() > 120 {
        return Err(DomainError::Validation(
            "idempotency_key 需 8~120 字符".into(),
        ));
    }
    Ok(t)
}

/// 抽卡入口的键来源：体字段优先、头兜底（`Idempotency-Key`）。
///
/// 头来源的值同样要过 8~120：不满足视同未提供（缺键 400），不能因为
/// 「从头上来的」就放行短键。
pub(super) fn draw_key(body_key: &str) -> DomainResult<String> {
    let trimmed = body_key.trim();
    let from_body = (8..=120)
        .contains(&trimmed.len())
        .then(|| trimmed.to_string());
    crate::http::idempotency::body_or_header(&from_body)
        .filter(|k| (8..=120).contains(&k.len()))
        .ok_or(DomainError::Validation(
            "idempotency_key 需 8~120 字符".into(),
        ))
}

/// 同键已入碎片账本 → 明确 400（而不是撞 UNIQUE 抛 500）。
pub(super) async fn reject_replayed(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    idem: &str,
    action: &str,
) -> DomainResult<()> {
    let seen: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM gacha_shard_ledger \
         WHERE idempotency_key = $1)",
    )
    .bind(idem)
    .fetch_one(&mut **tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if seen {
        return Err(DomainError::Validation(format!("重复的{action}请求")));
    }
    Ok(())
}

/// 一次抽卡的三个幂等键：券流水 / 碎片流水 / 抽卡留痕。
pub(super) struct DrawKeys {
    pub ticket: String,
    pub shard: String,
    pub draw: String,
}

pub(super) fn draw_keys(user_id: i64, raw: &str) -> DrawKeys {
    DrawKeys {
        ticket: format!("gacha:draw:{user_id}:{raw}"),
        shard: format!("gacha:shard:{user_id}:{raw}"),
        draw: format!("draw:{user_id}:{raw}"),
    }
}
