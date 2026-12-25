//! 管理端「清空上传量 / 下载量」的 SQL 唯一居所（FRAME §2：H 层禁 sqlx）。
//!
//! ⚠ 必须写流水而不是只 `UPDATE users SET uploaded = 0`：权威值是
//! `balance_baseline + SUM(traffic_ledger)`，worker 每次 announce 都重算
//! 覆盖快照——只改快照的话下一次 announce 就「复活」（0285 实测过的坑）。
//! 这里按**同一公式**算出权威值，写成一条 `-权威值` 的 ledger 行 ⇒ SUM 归零。
//!
//! 差额由服务端按库里的真实值算，所以不受 `/admin/users/adjust` 单次
//! ±1 TiB 上限的约束——它只会把值归到 0，不会凭空加量。

use super::Repo;
use crate::errors::{DomainError, DomainResult};

/// 与 worker `announce_flush::USER_FLUSH_LOCK` 同一键：点刷/对账/清空共用。
const USER_FLUSH_LOCK: &str = "announce:user_flush";

/// 一次清空的结果（新值 + 实际清掉的量，供审计详情与前端回显）。
#[derive(Debug, Clone, Copy)]
pub struct TrafficClearDone {
    pub uploaded: i64,
    pub downloaded: i64,
    pub cleared_uploaded: i64,
    pub cleared_downloaded: i64,
}

impl Repo {
    /// 把用户的上传量 / 下载量归零（至少传一项 true）。
    ///
    /// 必须先拿 worker `USER_FLUSH_LOCK` 同款事务级咨询锁，再另起语句读
    /// 权威值。READ COMMITTED 的语句快照不会因等行锁刷新：仅 `FOR UPDATE`
    /// 同句读 SUM，两个并发 clear 或 clear/worker 会用同一旧值重复扣。
    pub async fn clear_user_traffic(
        &self,
        user_id: i64,
        clear_uploaded: bool,
        clear_downloaded: bool,
        operator_id: i64,
        reason: &str,
    ) -> DomainResult<TrafficClearDone> {
        let mut tx = self
            .db
            .begin()
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
        // 和 worker 点刷/对账共用同一把事务级咨询锁（键必须与
        // announce_flush::USER_FLUSH_LOCK 一致："announce:user_flush"）。
        // 先拿锁、再通过下一条语句重新读，才能使并发 clear/worker 各自看到
        // 对方提交后的权威值；不能用同一句的 FOR UPDATE，语句快照不会刷新。
        sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
            .bind(USER_FLUSH_LOCK)
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
        let exists: Option<i64> =
            sqlx::query_scalar("SELECT id FROM users WHERE id = $1 FOR UPDATE")
                .bind(user_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?;
        exists.ok_or(DomainError::NotFound(user_id))?;
        // 锁内按 worker 同一公式重算：`balance_baseline + SUM(traffic_ledger)`。
        // 差额按权威值而不是 users 快照；负值权威值按 0 处理。
        let row: Option<(i64, i64)> = sqlx::query_as(
            "SELECT COALESCE(bb.base_up, 0) + COALESCE(l.up, 0)::bigint, \
                    COALESCE(bb.base_down, 0) + COALESCE(l.down, 0)::bigint \
             FROM users u \
             LEFT JOIN balance_baseline bb ON bb.user_id = u.id \
             LEFT JOIN LATERAL ( \
               SELECT sum(delta_up) AS up, sum(delta_down) AS down \
               FROM traffic_ledger WHERE user_id = u.id \
             ) l ON true \
             WHERE u.id = $1",
        )
        .bind(user_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        let (auth_up, auth_down) = row.ok_or(DomainError::NotFound(user_id))?;
        let neg_up = if clear_uploaded { auth_up.max(0) } else { 0 };
        let neg_down = if clear_downloaded {
            auth_down.max(0)
        } else {
            0
        };
        // 被清的一项归零；没清的一项对齐到权威值（快照此前可能落后/超前）
        let (new_up, new_down) = (
            if clear_uploaded { 0 } else { auth_up.max(0) },
            if clear_downloaded {
                0
            } else {
                auth_down.max(0)
            },
        );

        if neg_up != 0 || neg_down != 0 {
            // 负差额进流水 ⇒ SUM 归零；reason 前缀 admin-clear: 与 admin-adjust:
            // 区分，对账时一眼能认出是「清空」而不是「调整」
            sqlx::query(
                "INSERT INTO traffic_ledger (id, user_id, torrent_id, \
                 delta_up, delta_down, window_start, reason, operator_id) \
                 VALUES (nextval('traffic_ledger_id_seq'), $1, NULL, \
                         $2, $3, now(), $4, $5)",
            )
            .bind(user_id)
            .bind(-neg_up)
            .bind(-neg_down)
            .bind(reason)
            .bind(operator_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
        }
        sqlx::query(
            "UPDATE users SET uploaded = $2, downloaded = $3 WHERE id = $1",
        )
        .bind(user_id)
        .bind(new_up)
        .bind(new_down)
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
        tx.commit()
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;

        Ok(TrafficClearDone {
            uploaded: new_up,
            downloaded: new_down,
            cleared_uploaded: neg_up,
            cleared_downloaded: neg_down,
        })
    }
}

#[cfg(test)]
mod tests;
