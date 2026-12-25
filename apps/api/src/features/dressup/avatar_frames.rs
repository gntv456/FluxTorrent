//! Avatar frame ownership, checkout and wear share the same user row lock.

use crate::domain::shop::price_with_step;
use crate::errors::{DomainError, DomainResult};
use sqlx::{PgPool, Postgres, Transaction};

mod catalog;
pub(crate) mod delete_guard;
mod orders;
pub(crate) use catalog::list;
#[cfg(test)]
mod tests;

pub(super) type Tx<'a> = Transaction<'a, Postgres>;

pub(super) fn internal(e: sqlx::Error) -> DomainError {
    DomainError::Internal(e.into())
}

pub(super) async fn lock_user(tx: &mut Tx<'_>, uid: i64) -> DomainResult<()> {
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR UPDATE")
        .bind(uid)
        .fetch_optional(&mut **tx)
        .await
        .map_err(internal)?
        .ok_or(DomainError::NotFound(uid))?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct Offer {
    item_id: i64,
    name: String,
    config: serde_json::Value,
    price: i64,
    sold: i64,
    price_step: Option<i64>,
    price_max: Option<i64>,
    price_anchor_qty: i32,
    stock_quota: Option<i64>,
}

impl Offer {
    fn price(&self) -> DomainResult<i64> {
        price_with_step(
            self.price,
            self.sold,
            self.price_step,
            self.price_max,
            self.price_anchor_qty,
        )
    }

    fn in_stock(&self) -> bool {
        self.stock_quota.is_none_or(|quota| self.sold < quota)
    }
}

const OFFER_FIELDS: &str = "si.id AS item_id, si.name, si.config, si.price, \
     si.price_step, si.price_max, si.price_anchor_qty, si.stock_quota, \
     si.stock_used AS sold";

#[derive(sqlx::FromRow)]
struct FrameOffer {
    frame_id: i32,
    #[sqlx(flatten)]
    offer: Offer,
}

async fn owned_item(
    tx: &mut Tx<'_>,
    uid: i64,
    fid: i32,
) -> DomainResult<Option<i64>> {
    sqlx::query_scalar(
        "SELECT ud.item_id FROM user_dressups ud \
         JOIN avatar_frame_items m ON m.item_id = ud.item_id \
         WHERE ud.user_id = $1 AND m.frame_id = $2 \
           AND (ud.expires_at IS NULL OR ud.expires_at > now()) \
         ORDER BY ud.wearing DESC, ud.item_id LIMIT 1",
    )
    .bind(uid)
    .bind(fid)
    .fetch_optional(&mut **tx)
    .await
    .map_err(internal)
}

pub(super) async fn set_worn(
    tx: &mut Tx<'_>,
    uid: i64,
    frame: Option<(i32, i64)>,
) -> DomainResult<()> {
    sqlx::query(
        "UPDATE user_dressups ud SET wearing = FALSE FROM shop_items si \
         WHERE si.id = ud.item_id AND si.kind = 'avatar_frame' \
           AND ud.user_id = $1 AND ud.wearing",
    )
    .bind(uid)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    if let Some((_, item)) = frame {
        sqlx::query(
            "UPDATE user_dressups SET wearing = TRUE \
             WHERE user_id = $1 AND item_id = $2",
        )
        .bind(uid)
        .bind(item)
        .execute(&mut **tx)
        .await
        .map_err(internal)?;
    }
    sqlx::query("UPDATE users SET avatar_frame_id = $2 WHERE id = $1")
        .bind(uid)
        .bind(frame.map(|(fid, _)| fid))
        .execute(&mut **tx)
        .await
        .map_err(internal)?;
    Ok(())
}

pub(super) async fn take_off(
    tx: &mut Tx<'_>,
    uid: i64,
    item: i64,
    fid: Option<i32>,
) -> DomainResult<()> {
    let changed = sqlx::query(
        "UPDATE user_dressups SET wearing = FALSE \
         WHERE user_id = $1 AND item_id = $2 AND wearing",
    )
    .bind(uid)
    .bind(item)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    if changed.rows_affected() > 0 {
        sqlx::query(
            "UPDATE users SET avatar_frame_id = NULL \
             WHERE id = $1 AND avatar_frame_id = $2",
        )
        .bind(uid)
        .bind(fid)
        .execute(&mut **tx)
        .await
        .map_err(internal)?;
    }
    Ok(())
}

pub(crate) async fn equip(
    db: &PgPool,
    uid: i64,
    fid: Option<i32>,
) -> DomainResult<()> {
    let mut tx = db.begin().await.map_err(internal)?;
    lock_user(&mut tx, uid).await?;
    let frame = if let Some(fid) = fid {
        let item = match owned_item(&mut tx, uid, fid).await? {
            Some(item) => item,
            None => {
                let offer: Offer = sqlx::query_as(&format!(
                    "SELECT {OFFER_FIELDS} FROM avatar_frame_items m \
                     JOIN shop_items si ON si.id = m.item_id \
                     WHERE m.frame_id = $1 AND si.active \
                     ORDER BY si.id LIMIT 1 FOR UPDATE OF si",
                ))
                .bind(fid)
                .fetch_optional(&mut *tx)
                .await
                .map_err(internal)?
                .ok_or(DomainError::NotFound(fid as i64))?;
                let nonce = uuid::Uuid::new_v4();
                let key = format!("avatar-frame:{uid}:{nonce}");
                checkout(&mut tx, uid, fid, &offer, &key).await?;
                offer.item_id
            }
        };
        Some((fid, item))
    } else {
        None
    };
    set_worn(&mut tx, uid, frame).await?;
    tx.commit().await.map_err(internal)
}

pub(crate) async fn buy(
    db: &PgPool,
    uid: i64,
    item_id: i64,
    idem: &str,
) -> DomainResult<serde_json::Value> {
    let mut tx = db.begin().await.map_err(internal)?;
    lock_user(&mut tx, uid).await?;
    let prior: Option<(i64, i64, String)> = sqlx::query_as(
        "SELECT user_id, item_id, fulfill_state FROM shop_orders \
         WHERE idempotency_key = $1",
    )
    .bind(idem)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?;
    if let Some((buyer, item, state)) = prior {
        if (buyer, item) == (uid, item_id) && state == "done" {
            return Ok(serde_json::json!({
                "replayed": true, "item_id": item_id, "orders": 1,
            }));
        }
        return Err(DomainError::Validation("该订单键已使用".into()));
    }
    let FrameOffer {
        frame_id: fid,
        offer,
    } = sqlx::query_as(&format!(
        "SELECT m.frame_id, {OFFER_FIELDS} FROM avatar_frame_items m \
         JOIN shop_items si ON si.id = m.item_id \
         WHERE si.id = $1 AND si.active FOR UPDATE OF si",
    ))
    .bind(item_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?
    .ok_or(DomainError::NotFound(item_id))?;
    if owned_item(&mut tx, uid, fid).await?.is_some() {
        return Err(DomainError::Validation(
            "你已拥有该装扮，无需重复购买".into(),
        ));
    }
    let price = checkout(&mut tx, uid, fid, &offer, idem).await?;
    tx.commit().await.map_err(internal)?;
    Ok(serde_json::json!({
        "item": offer.name, "price": price, "qty": 1, "idempotency_key": idem,
    }))
}

async fn checkout(
    tx: &mut Tx<'_>,
    uid: i64,
    fid: i32,
    offer: &Offer,
    idem: &str,
) -> DomainResult<i64> {
    let pending: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM shop_orders o \
         JOIN avatar_frame_items m ON m.item_id = o.item_id \
         WHERE o.user_id = $1 AND m.frame_id = $2 \
           AND o.fulfill_state = 'frozen')",
    )
    .bind(uid)
    .bind(fid)
    .fetch_one(&mut **tx)
    .await
    .map_err(internal)?;
    if pending {
        return Err(DomainError::Validation(
            "已有订单正在处理，请稍后重试".into(),
        ));
    }
    if !offer.in_stock() {
        return Err(DomainError::Validation("该道具已售罄".into()));
    }
    let price = offer.price()?;
    orders::complete(tx, uid, offer, price, idem).await?;
    Ok(price)
}
