//! 抽卡碎片快照的共用原语（拆自 gacha_http/craft.rs）。
//!
//! 为什么单独一个文件：碎片余额行 `gacha_shard_balance` 原先只有抽卡路径会
//! 建，而分解/兑换/升级三条口共用的 `shard_move` 直接 `SELECT … FOR UPDATE`
//! 假设它存在（P-353：只在流水里有碎片的会员一进消费口就 500）。建行与播种
//! 值这个「谁都会踩」的形状必须有唯一一处实现，否则每处都会各自长出来。

use crate::errors::{DomainError, DomainResult};

/// 保证该会员有碎片快照行，并按**流水净额**播种。
///
/// 快照以流水为准是本仓既有口径（`traffic_ledger` 的 6h reconcile 同理）：
/// 按 0 播种会把只在 `gacha_shard_ledger` 里的历史碎片静默吞掉（真库 A/B：
/// 按 0 播种余额 0、按 sum(delta) 播种余额 100，且「余额≠流水」人数 1→0）。
pub(super) async fn ensure_shard_row(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: i64,
) -> DomainResult<()> {
    // 播种值夹到 0：流水净额一旦为负（历史补发没写流水 / 手工改过余额），
    // CHECK (balance >= 0) 在求值阶段就报错，ON CONFLICT DO NOTHING 吞不掉
    // ⇒ 该用户抽卡/合成/升级/分解永久 500。票侧 ensure_ticket_row 早已这么
    // 修过并实测复现，碎片侧同款漏洞。
    sqlx::query(
        "INSERT INTO gacha_shard_balance (user_id, balance) \
         SELECT $1, GREATEST(COALESCE((SELECT sum(delta) \
                              FROM gacha_shard_ledger \
                              WHERE user_id = $1), 0), 0)::int \
         ON CONFLICT (user_id) DO NOTHING",
    )
    .bind(user_id)
    .execute(&mut **tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(())
}

/// 读侧口径：**有快照用快照，没有快照用流水净额**（与 `ensure_shard_row`
/// 的播种是同一条尺子）。旧读口写死 `COALESCE(balance, 0)`，于是只在
/// `gacha_shard_ledger` 里有碎片的会员，一进 `/gacha/me` 就看到
/// `shardBalance: 0`——等于当面宣告他被清零了（现网实证：user 69
/// 流水净额 100、无快照行，读口回 0）。消费口会自愈建行，但展示不必
/// 等到那一刻才说实话。
pub(super) async fn shard_balance<'e, E>(
    exe: E,
    user_id: i64,
) -> DomainResult<i32>
where
    E: sqlx::PgExecutor<'e>,
{
    let v: Option<i32> = sqlx::query_scalar(
        "SELECT COALESCE((SELECT balance FROM gacha_shard_balance \
         WHERE user_id = $1), \
         (SELECT COALESCE(sum(delta), 0)::int FROM gacha_shard_ledger \
          WHERE user_id = $1))",
    )
    .bind(user_id)
    .fetch_optional(exe)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(v.unwrap_or(0))
}

/// 保证该会员有券快照行，并按**流水净额**播种（2026-12-01 审计）。
///
/// 与 [`ensure_shard_row`] 同因：抽卡口与签到口原先都是
/// `INSERT … VALUES (uid, 0) ON CONFLICT DO NOTHING`，于是「只在
/// `gacha_ticket_ledger` 里有券、没有快照行」的会员一进消费口，
/// 行被建成 0 —— 券在眼皮底下蒸发，之后 balance_after 也整条断链
/// （碎片侧 P-353 已修过同一形状，券侧漏改）。
pub(crate) async fn ensure_ticket_row(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: i64,
) -> DomainResult<()> {
    // GREATEST(…, 0)：CHECK (balance >= 0) 是**检查约束**，`ON CONFLICT DO NOTHING`
    // 只吞唯一键冲突、吞不了它——流水净额一旦为负（历史补券没写流水 / 手工改过
    // 余额），这条 INSERT 在求值阶段就报错，哪怕快照行已存在 ⇒ 该用户抽卡永久
    // 500（实测复现）。播种值夹到 0 即可：净额为负说明账本不可信，交给余额列。
    sqlx::query(
        "INSERT INTO gacha_ticket_balance (user_id, balance) \
         SELECT $1, GREATEST(COALESCE((SELECT sum(delta) \
                              FROM gacha_ticket_ledger \
                              WHERE user_id = $1), 0), 0)::int \
         ON CONFLICT (user_id) DO NOTHING",
    )
    .bind(user_id)
    .execute(&mut **tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(())
}

/// 读快照（行必须已存在；调用前先 `ensure_shard_row`），并加行锁防并发。
pub(super) async fn lock_shard_balance(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: i64,
) -> DomainResult<i32> {
    ensure_shard_row(tx, user_id).await?;
    sqlx::query_scalar(
        "SELECT balance FROM gacha_shard_balance WHERE user_id = $1 \
         FOR UPDATE",
    )
    .bind(user_id)
    .fetch_one(&mut **tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))
}
