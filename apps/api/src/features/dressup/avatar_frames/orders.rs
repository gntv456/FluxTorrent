use super::{internal, Offer, Tx};
use crate::economy_http::{spend_spark_tx, SpendOutcome};
use crate::errors::{DomainError, DomainResult};

/// No external fulfillment is needed: complete the order, ledger and
/// entitlement in one transaction, so there is nothing for the worker to retry.
pub(super) async fn complete(
    tx: &mut Tx<'_>,
    uid: i64,
    offer: &Offer,
    price: i64,
    idem: &str,
) -> DomainResult<()> {
    let item_id = offer.item_id;
    let spent =
        spend_spark_tx(tx, uid, price, "shop", idem, "shop_item", item_id)
            .await?;
    if matches!(spent, SpendOutcome::Replayed) {
        return Err(DomainError::Validation("该订单键已使用".into()));
    }
    sqlx::query(
        "UPDATE shop_items SET stock_used = stock_used + 1 WHERE id = $1",
    )
    .bind(item_id)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    let oid: i64 = sqlx::query_scalar(
        "INSERT INTO shop_orders \
         (user_id, item_id, price, idempotency_key, config_snapshot, \
          effect_applied, fulfill_state, frozen_amount, \
          frozen_at, fulfilled_at) \
         VALUES ($1, $2, $3, $4, $5, TRUE, 'done', $3, now(), now()) \
         RETURNING id",
    )
    .bind(uid)
    .bind(item_id)
    .bind(price)
    .bind(idem)
    .bind(&offer.config)
    .fetch_one(&mut **tx)
    .await
    .map_err(internal)?;
    sqlx::query(
        "INSERT INTO shop_freezes \
         (order_id, user_id, amount, state, settled_at) \
         VALUES ($1, $2, $3, 'consumed', now())",
    )
    .bind(oid)
    .bind(uid)
    .bind(price)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    sqlx::query(
        "INSERT INTO user_dressups (user_id, item_id, source) \
         VALUES ($1, $2, 'buy') \
         ON CONFLICT (user_id, item_id) DO UPDATE \
         SET expires_at = NULL, wearing = FALSE, source = 'buy', \
             created_at = now()",
    )
    .bind(uid)
    .bind(item_id)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    Ok(())
}
