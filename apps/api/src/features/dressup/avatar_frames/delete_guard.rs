//! 头像框物理删除前的权益守卫。展示列不是所有权：只认有效
//! `user_dressups` 的未过期拥有行，未佩戴的权益同样会拦住删除。

use sqlx::{Postgres, Transaction};

use crate::errors::{DomainError, DomainResult};

use super::internal;

fn blocked_message(blocked: &[(i32, i64)]) -> String {
    let detail = blocked
        .iter()
        .map(|(id, n)| format!("{id}（{n} 人）"))
        .collect::<Vec<_>>()
        .join("、");
    format!(
        "以下头像框仍有有效用户权益，不能删除：{detail}。\
         请先处理这些权益，或下架对应商品。"
    )
}

/// 锁住所有映射到待删框的 SKU 行；购买/佩戴下单都会 `FOR UPDATE OF si`，
/// 因而与本次权益检查、删除严格串行。
async fn lock_mapped_skus(
    tx: &mut Transaction<'_, Postgres>,
    frame_ids: &[i32],
) -> DomainResult<()> {
    let _ids: Vec<i64> = sqlx::query_scalar(
        "SELECT si.id FROM avatar_frame_items m \
         JOIN shop_items si ON si.id = m.item_id \
         WHERE m.frame_id = ANY($1) \
         ORDER BY si.id FOR UPDATE OF si",
    )
    .bind(frame_ids)
    .fetch_all(&mut **tx)
    .await
    .map_err(internal)?;
    Ok(())
}

async fn reject_live_entitlements(
    tx: &mut Transaction<'_, Postgres>,
    frame_ids: &[i32],
) -> DomainResult<()> {
    let blocked: Vec<(i32, i64)> = sqlx::query_as(
        "SELECT m.frame_id, count(DISTINCT ud.user_id)::bigint \
         FROM avatar_frame_items m \
         JOIN user_dressups ud ON ud.item_id = m.item_id \
         WHERE m.frame_id = ANY($1) \
           AND (ud.expires_at IS NULL OR ud.expires_at > now()) \
         GROUP BY m.frame_id ORDER BY m.frame_id",
    )
    .bind(frame_ids)
    .fetch_all(&mut **tx)
    .await
    .map_err(internal)?;
    if blocked.is_empty() {
        return Ok(());
    }
    Err(DomainError::Validation(blocked_message(&blocked)))
}

async fn clear_frame_refs(
    tx: &mut Transaction<'_, Postgres>,
    frame_ids: &[i32],
) -> DomainResult<()> {
    sqlx::query(
        "UPDATE user_dressups ud SET wearing = FALSE \
         FROM avatar_frame_items m \
         WHERE m.item_id = ud.item_id AND m.frame_id = ANY($1) \
           AND ud.wearing",
    )
    .bind(frame_ids)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    sqlx::query(
        "UPDATE users SET avatar_frame_id = NULL \
         WHERE avatar_frame_id = ANY($1)",
    )
    .bind(frame_ids)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    Ok(())
}

/// 管理员删除单个头像框。先锁框、锁映射 SKU、查有效权益；有权益就
/// 返回 400，框、佩戴状态、展示列与拥有行都不改。
pub(crate) async fn delete_frame(
    tx: &mut Transaction<'_, Postgres>,
    id: i32,
) -> DomainResult<()> {
    let exists: Option<i32> = sqlx::query_scalar(
        "SELECT id FROM avatar_frames WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await
    .map_err(internal)?;
    if exists.is_none() {
        return Err(DomainError::NotFound(id as i64));
    }
    let ids = [id];
    lock_mapped_skus(tx, &ids).await?;
    reject_live_entitlements(tx, &ids).await?;
    clear_frame_refs(tx, &ids).await?;
    sqlx::query("DELETE FROM avatar_frames WHERE id = ANY($1)")
        .bind(ids.as_slice())
        .execute(&mut **tx)
        .await
        .map_err(internal)?;
    Ok(())
}

/// 素材包纯覆盖：只允许删除对外无有效权益的框；任一被删框有有效
/// 权益就整包拒绝（调用方事务回滚），并返回完整的拒绝清单。
pub(crate) async fn delete_absent_frames(
    tx: &mut Transaction<'_, Postgres>,
    keep: &[i32],
) -> DomainResult<()> {
    let doomed: Vec<i32> = sqlx::query_scalar(
        "SELECT id FROM avatar_frames WHERE NOT (id = ANY($1)) \
         ORDER BY id FOR UPDATE",
    )
    .bind(keep)
    .fetch_all(&mut **tx)
    .await
    .map_err(internal)?;
    if doomed.is_empty() {
        return Ok(());
    }
    lock_mapped_skus(tx, &doomed).await?;
    reject_live_entitlements(tx, &doomed).await?;
    clear_frame_refs(tx, &doomed).await?;
    sqlx::query("DELETE FROM avatar_frames WHERE id = ANY($1)")
        .bind(&doomed)
        .execute(&mut **tx)
        .await
        .map_err(internal)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::blocked_message;

    #[test]
    fn blocked_message_lists_each_frame_with_user_count() {
        let msg = blocked_message(&[(3, 2), (8, 1)]);
        assert!(msg.contains("3（2 人）"));
        assert!(msg.contains("8（1 人）"));
        assert!(msg.contains("不能删除"));
    }
}
