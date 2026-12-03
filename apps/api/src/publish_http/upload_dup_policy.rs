//! 同内容重复发布处置（0541 自 upload_precheck.rs 拆出：行数门只许瘦）。
//!
//! `upload_dup_policy`：`suggest` / `block`（默认，同一颗内容不许重复
//! 发布——0541 出厂档）/ `group`。判据用 `pieces_hash`（同内容不同
//! 分片大小的重打包也能命中），不用标题。
//! 三档语义与面板文案见 settings_meta（0286 种、0436 归组、0541 改口）。

use sqlx::PgPool;

use crate::errors::{DomainError, DomainResult};

/// 重复发布判定结果。
pub(crate) enum DupVerdict {
    /// 放行（只回 same_source 提示，不拦）
    Allow,
    /// 自动并入既有聚合组
    AutoGroup(i64),
}

pub(crate) async fn dup_policy(
    db: &PgPool,
    pieces_hash: &str,
) -> DomainResult<DupVerdict> {
    if pieces_hash.is_empty() {
        return Ok(DupVerdict::Allow);
    }
    let policy = setting_str(db, "upload_dup_policy", "block").await;
    // 未登记档位不得静默升到最严档（P-510）：库里一旦落成代码不认的值
    // （现网就被探针写进过 'warn'），旧写法会一路走到兜底分支按「拦下」
    // 拒绝全站同内容重发，而面板显示的仍是那个不存在的档——两本账。
    // 兜底按出厂档 block 拦下并告警（0541 起出厂档是 block 不是 suggest）。
    if !matches!(policy.as_str(), "suggest" | "block" | "group") {
        tracing::warn!(
            policy = %policy,
            "upload_dup_policy 档位未登记，按出厂档 block 拦下"
        );
        return Err(dup_blocked(None));
    }
    if policy == "suggest" {
        return Ok(DupVerdict::Allow);
    }
    let hit: Option<(i64, String, Option<i64>)> = sqlx::query_as(
        "SELECT id, name, group_id FROM torrents WHERE pieces_hash = $1 \
         AND pieces_hash <> '' AND approval_status <> 3 ORDER BY id LIMIT 1",
    )
    .bind(pieces_hash)
    .fetch_optional(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((id, name, gid)) = hit else {
        return Ok(DupVerdict::Allow);
    };
    if policy == "group" {
        // 命中已有组就锁进去；没组的旧种就地建组，避免「策略要求并组但无处可并」
        let gid = match gid {
            Some(g) => g,
            None => {
                let id64: i64 = sqlx::query_scalar(
                    r#"INSERT INTO torrent_groups (name, created_at)
                    VALUES ($1, now()) RETURNING id"#,
                )
                .bind(&name)
                .fetch_one(db)
                .await
                .map_err(|e| DomainError::Internal(e.into()))?;
                sqlx::query("UPDATE torrents SET group_id = $2 WHERE id = $1")
                    .bind(id)
                    .bind(id64)
                    .execute(db)
                    .await
                    .map_err(|e| DomainError::Internal(e.into()))?;
                id64
            }
        };
        return Ok(DupVerdict::AutoGroup(gid));
    }
    Err(dup_blocked(Some((id, &name))))
}

async fn setting_str(db: &PgPool, name: &str, default: &str) -> String {
    sqlx::query_scalar(
        r#"SELECT COALESCE((SELECT value FROM site_settings
        WHERE name = $1), $2)"#,
    )
    .bind(name)
    .bind(default)
    .fetch_one(db)
    .await
    .unwrap_or_else(|_| default.to_string())
}

/// `block` 档（含未登记档位兜底）的拒绝。文案恒为一条静态句（校验串
/// 门禁：format! 拼句无法进译文表）；命中种子的 id/名称走 tracing 留痕，
/// 发布者拿到「同内容种子已存在」后可在站内搜到那颗种去并组。
fn dup_blocked(hit: Option<(i64, &str)>) -> DomainError {
    if let Some((id, name)) = hit {
        tracing::info!(
            dup_hit_id = id,
            dup_hit_name = %name,
            "upload 拒绝：同内容种子命中（pieces_hash）"
        );
    }
    DomainError::Validation(
        "同内容种子已存在：同一颗内容不能重复发布，请改做种或并组，不要重发"
            .into(),
    )
}

#[cfg(test)]
mod tests {
    use super::dup_blocked;

    /// block 档拒绝文案恒为静态句：不含命中细节（走 tracing），但给行动指引。
    #[test]
    fn blocked_message_is_static_and_actionable() {
        let e = dup_blocked(Some((42, "Some Movie 2024 1080p")));
        let msg = e.to_string();
        assert!(msg.contains("同内容种子已存在"));
        assert!(msg.contains("不能重复发布"));
        assert!(msg.contains("并组"));
        assert!(!msg.contains("42"), "细节走 tracing，不进文案：{msg}");
    }

    /// 兜底路径（未登记档位）与常规 block 同一句话。
    #[test]
    fn blocked_message_same_without_hit() {
        assert_eq!(
            dup_blocked(None).to_string(),
            dup_blocked(Some((1, "x"))).to_string()
        );
    }
}
