use super::{internal, FrameOffer, PgPool, OFFER_FIELDS};
use crate::errors::DomainResult;

#[derive(sqlx::FromRow, serde::Serialize)]
pub(crate) struct FrameListing {
    id: i32,
    name: String,
    css: String,
    image_url: Option<String>,
    #[sqlx(skip)]
    price: Option<i64>,
    owned: bool,
}

pub(crate) async fn list(
    db: &PgPool,
    uid: Option<i64>,
) -> DomainResult<Vec<FrameListing>> {
    let mut rows: Vec<FrameListing> = sqlx::query_as(
        "SELECT f.id, f.name, f.css, f.image_url, EXISTS( \
           SELECT 1 FROM avatar_frame_items m JOIN user_dressups ud \
           ON ud.item_id = m.item_id \
           WHERE m.frame_id = f.id AND ud.user_id = $1 \
           AND (ud.expires_at IS NULL OR ud.expires_at > now())) AS owned \
         FROM avatar_frames f ORDER BY f.sort, f.id",
    )
    .bind(uid)
    .fetch_all(db)
    .await
    .map_err(internal)?;
    let offers: Vec<FrameOffer> = sqlx::query_as(&format!(
        "SELECT DISTINCT ON (m.frame_id) m.frame_id, {OFFER_FIELDS} \
         FROM avatar_frame_items m JOIN shop_items si ON si.id = m.item_id \
         WHERE si.active ORDER BY m.frame_id, si.id",
    ))
    .fetch_all(db)
    .await
    .map_err(internal)?;
    for FrameOffer {
        frame_id: fid,
        offer,
    } in offers
    {
        if let Some(frame) = rows.iter_mut().find(|row| row.id == fid) {
            if offer.in_stock() {
                frame.price = offer.price().ok();
            }
        }
    }
    Ok(rows)
}
