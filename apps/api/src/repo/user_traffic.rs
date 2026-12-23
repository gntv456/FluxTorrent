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
    /// 行锁必须在**事务里**拿才有用：锁住 users 行后，读当前值与写差额之间
    /// worker 的快照重算（`UPDATE users … FROM (…)`）会排在我们后面，
    /// 不会出现「读了 5GB、worker 刚把它改成 6GB、我们只扣 5GB」的漏扣。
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
        // 行锁住 users 行后，在同一事务里按 **worker 同一公式** 算权威值
        // （`balance_baseline + SUM(traffic_ledger)`，见 worker announce_flush）。
        // 差额按权威值而不是 users 快照：快照与权威值不一致时（手工改过库、
        // worker 尚未重算）按快照扣会漏——下一次 announce 就把差额「复活」。
        // 本地库实测过：快照 0 / 权威值 50GB 的账号，按快照清完 worker 一跑
        // 又写回 50GB。负值权威值按 0 处理（不会凭空加量）。
        let row: Option<(i64, i64)> = sqlx::query_as(
            "SELECT COALESCE(bb.base_up, 0) + COALESCE(l.up, 0)::bigint, \
                    COALESCE(bb.base_down, 0) + COALESCE(l.down, 0)::bigint \
             FROM users u \
             LEFT JOIN balance_baseline bb ON bb.user_id = u.id \
             LEFT JOIN LATERAL ( \
               SELECT sum(delta_up) AS up, sum(delta_down) AS down \
               FROM traffic_ledger WHERE user_id = u.id \
             ) l ON true \
             WHERE u.id = $1 FOR UPDATE OF u",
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
