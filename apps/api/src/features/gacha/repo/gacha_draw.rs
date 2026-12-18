//! 抽卡发放的 SQL 唯一居所（FRAME §2：H 层不下沉 sqlx）。
//!
//! 消费方：`gacha_http/draw.rs`（发放事务内逐行调用）。三件事：
//! 1. `card_hit` —— lit_at + dupe_shards 一查两得（重复卡自动分解的
//!    判定源，概率页承诺口径）；
//! 2. `upsert_user_card` —— 持有 +1 / 首抽点亮（ever-lit 语义 0232）；
//! 3. `insert_draw_row` —— gacha_draws 留痕行（shards 含 dupe 结算）。

use crate::errors::{DomainError, DomainResult};
use crate::repo::Repo;
use chrono::{DateTime, Utc};

/// 卡命中态：lit_at = None 即首抽（isNew），Some 即重复（发 dupe_shards）。
pub type CardHit = (Option<DateTime<Utc>>, i32);

/// 事务内读写两用（&Pool 与 &mut Transaction 都实现该 executor）。
async fn card_hit_exec<'e, E>(
    db: E,
    user_id: i64,
    card_id: i64,
) -> DomainResult<CardHit>
where
    E: sqlx::PgExecutor<'e>,
{
    Ok(sqlx::query_as(
        "SELECT uc.lit_at, c.dupe_shards \
         FROM gacha_cards c LEFT JOIN gacha_user_cards uc \
         ON uc.card_id = c.id AND uc.user_id = $1 \
         WHERE c.id = $2",
    )
    .bind(user_id)
    .bind(card_id)
    .fetch_one(db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?)
}

pub async fn card_hit(
    db: &sqlx::PgPool,
    user_id: i64,
    card_id: i64,
) -> DomainResult<CardHit> {
    card_hit_exec(db, user_id, card_id).await
}

/// 事务内形态（draw 发放事务同事务读）。
pub async fn card_hit_tx(
    tx: &mut sqlx::PgConnection,
    user_id: i64,
    card_id: i64,
) -> DomainResult<CardHit> {
    card_hit_exec(&mut *tx, user_id, card_id).await
}

/// 持有 +1 / 首抽点亮。conflict 语义：held 累加，lit_at 不动（ever-lit）。
pub async fn upsert_user_card(
    tx: &mut sqlx::PgConnection,
    user_id: i64,
    card_id: i64,
    first_source: &str,
) -> DomainResult<u64> {
    Ok(sqlx::query(
        "INSERT INTO gacha_user_cards \
         (user_id, card_id, held, lit_at, first_source) \
         VALUES ($1, $2, 1, now(), $3) \
         ON CONFLICT (user_id, card_id) \
         DO UPDATE SET held = gacha_user_cards.held + 1",
    )
    .bind(user_id)
    .bind(card_id)
    .bind(first_source)
    .execute(tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected())
}

/// 单抽留痕行。shards 由调用侧算好（档位碎片 + dupe 结算）。
#[allow(clippy::too_many_arguments)]
pub async fn insert_draw_row(
    tx: &mut sqlx::PgConnection,
    user_id: i64,
    banner_id: i64,
    seq: i32,
    output_type: &str,
    rarity: Option<&str>,
    card_id: Option<i64>,
    shards: i32,
    pity_at: i32,
    was_pity: bool,
    is_new: bool,
    seed: i64,
    idempotency_key: &str,
) -> DomainResult<u64> {
    Ok(sqlx::query(
        "INSERT INTO gacha_draws (user_id, banner_id, seq, \
         output_type, rarity, card_id, shards, pity_at, was_pity, \
         is_new, seed, idempotency_key) \
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
    )
    .bind(user_id)
    .bind(banner_id)
    .bind(seq)
    .bind(output_type)
    .bind(rarity)
    .bind(card_id)
    .bind(shards)
    .bind(pity_at)
    .bind(was_pity)
    .bind(is_new)
    .bind(seed)
    .bind(idempotency_key)
    .execute(tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?
    .rows_affected())
}
