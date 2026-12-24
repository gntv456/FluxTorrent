//! M25 装扮中心：列表/佩戴。
//! 从 economy_http.rs 按域拆出。

use actix_web::{get, post, web, HttpRequest, Responder};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::features::dressup::avatar_frames::{
    internal, lock_user, set_worn, take_off, Tx,
};
use crate::http::require_auth;
use crate::state::AppState;

/// 经济路由（挂载进主 /api/v1 scope，单 scope 避免遮蔽）

// ============ M25 装扮中心 ============

#[derive(sqlx::FromRow, serde::Serialize)]
struct DressupRow {
    item_id: i64,
    name: String,
    kind: String,
    price: i64,
    available: bool,
    #[serde(skip)]
    sold: i64,
    #[serde(skip)]
    price_step: Option<i64>,
    #[serde(skip)]
    price_max: Option<i64>,
    #[serde(skip)]
    price_anchor_qty: i32,
    slot: Option<String>,
    owned: bool,
    wearing: bool,
    /// 拥有来源：`buy` 商店买入 / `prize` 娱乐屋奖品 / `gift`、`admin`。
    /// 未拥有时是空串 —— 这张列表本来就带全部装扮，不能拿它当拥有判定。
    source: String,
    /// 0207：装扮 SKU 的 config（frame_id 供前端预览头像框）
    config: serde_json::Value,
}

/// 装扮列表（拥有状态 + 佩戴中）。排序（0207b）：头像框按框库 sort 顺序
/// （JOIN avatar_frames 取 sort，四季框自然成序列），其余按价格——
/// 此前裸 ORDER BY price 让四季框金→蓝→秋→冬→夏→春乱跳，看着像 bug。
#[get("/dressup/list")]
async fn dressup_list(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    // Rust 侧排序（0207b）：框类按 (avatar_frames.sort, id)，其余按 (price, id)。
    // 框库 sort 需要另一查——列表最多二十来行，直接查全表 sort 映射最直白。
    let frame_sort: Vec<(i32, i32)> =
        sqlx::query_as("SELECT id, sort FROM avatar_frames ORDER BY sort, id")
            .fetch_all(&state.repo.db)
            .await
            .map_err(|e| DomainError::Internal(e.into()))?;
    let mut rows: Vec<DressupRow> = sqlx::query_as(
        "SELECT si.id AS item_id, si.name, si.kind, si.price, \
         (si.active AND (si.stock_quota IS NULL OR \
          si.stock_used < si.stock_quota)) AS available, \
         si.stock_used AS sold, si.price_step, si.price_max, si.price_anchor_qty, \
         CASE WHEN m.frame_id IS NOT NULL THEN 'avatar_frame' \
              ELSE si.config->>'slot' END AS slot, \
         CASE WHEN m.frame_id IS NOT NULL \
              THEN si.config || jsonb_build_object('frame_id', m.frame_id) \
              ELSE si.config END AS config, \
         EXISTS(SELECT 1 FROM user_dressups ud \
         WHERE ud.user_id = $1 AND ud.item_id = si.id \
           AND (ud.expires_at IS NULL OR ud.expires_at > now())) AS owned, \
         COALESCE((SELECT ud.wearing FROM user_dressups ud \
         WHERE ud.user_id = $1 AND ud.item_id = si.id \
           AND (ud.expires_at IS NULL OR ud.expires_at > now())), FALSE) \
         AS wearing, \
         COALESCE((SELECT ud.source FROM user_dressups ud \
         WHERE ud.user_id = $1 AND ud.item_id = si.id), '') AS source \
         FROM shop_items si \
         LEFT JOIN avatar_frame_items m ON m.item_id = si.id \
         WHERE (si.active OR (m.frame_id IS NOT NULL AND EXISTS ( \
           SELECT 1 FROM user_dressups ud WHERE ud.user_id = $1 \
           AND ud.item_id = si.id \
           AND (ud.expires_at IS NULL OR ud.expires_at > now())))) \
         AND (m.frame_id IS NOT NULL OR si.kind IN \
         ('animated_avatar','rainbow_id','rainbow_name'))",
    )
    .bind(auth.id)
    .fetch_all(&state.repo.db)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    for row in rows.iter_mut().filter(|r| r.available) {
        match crate::domain::shop::price_with_step(
            row.price,
            row.sold,
            row.price_step,
            row.price_max,
            row.price_anchor_qty,
        ) {
            Ok(price) => row.price = price,
            Err(_) => row.available = false,
        }
    }
    let frame_order = |fid: i64| -> (i64, i64) {
        let s = frame_sort
            .iter()
            .find(|(id, _)| {
                i32::try_from(fid).map(|f| f == *id).unwrap_or(false)
            })
            .map(|(_, s)| *s as i64);
        (s.unwrap_or(i64::MAX), fid)
    };
    rows.sort_by(|a, b| {
        let key = |r: &DressupRow| {
            if r.kind == "avatar_frame" {
                let fid = r
                    .config
                    .get("frame_id")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(i64::MAX);
                (0, frame_order(fid).0, frame_order(fid).1)
            } else {
                (1, r.price, r.item_id)
            }
        };
        key(a).cmp(&key(b))
    });
    Ok(ok(rows))
}

#[derive(Deserialize)]
struct WearReq {
    item_id: i64,
    wear: bool,
}

/// 动态头像落地 URL：优先管理员填的 config.avatar_url；0207 两款内置
/// 款式只有 effect，回落到站内 SVG 动图（否则买了也戴不上）。
/// effect 走白名单，不把任意配置拼成站内路径。
fn animated_avatar_url(cfg: &serde_json::Value) -> Option<String> {
    if let Some(url) = cfg
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        return Some(url.to_string());
    }
    let path = match cfg.get("effect").and_then(|v| v.as_str()) {
        Some("neon_pulse") => "/avatars/animated/neon_pulse.svg",
        Some("pixel_ring") => "/avatars/animated/pixel_ring.svg",
        _ => return None,
    };
    Some(path.to_string())
}

/// 佩戴/摘下（同类互斥由 DB 触发器保证：佩戴前先摘同类）
#[post("/dressup/wear")]
async fn dressup_wear(
    req: HttpRequest,
    state: web::Data<std::sync::Arc<AppState>>,
    body: web::Json<WearReq>,
) -> DomainResult<impl Responder> {
    let auth = require_auth(&req, &state).await?;
    let mut tx = state.repo.db.begin().await.map_err(internal)?;
    lock_user(&mut tx, auth.id).await?;
    let owned: Option<OwnedDressup> = sqlx::query_as(
        "SELECT si.config->>'slot' AS slot, si.kind, si.config, \
         m.frame_id, ud.wearing FROM user_dressups ud \
         JOIN shop_items si ON si.id = ud.item_id \
         LEFT JOIN avatar_frame_items m ON m.item_id = si.id \
         WHERE ud.user_id = $1 AND ud.item_id = $2 \
           AND (ud.expires_at IS NULL OR ud.expires_at > now())",
    )
    .bind(auth.id)
    .bind(body.item_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?;
    let owned = owned.ok_or_else(|| {
        DomainError::Validation("尚未拥有该装扮（先在商店购买）".into())
    })?;
    if owned.kind == "avatar_frame" {
        if body.wear {
            let fid =
                owned.frame_id.ok_or(DomainError::NotFound(body.item_id))?;
            set_worn(&mut tx, auth.id, Some((fid, body.item_id))).await?;
        } else {
            take_off(&mut tx, auth.id, body.item_id, owned.frame_id).await?;
        }
    } else {
        set_other_dressup(&mut tx, auth.id, &body, owned).await?;
    }
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    state
        .repo
        .audit(
            Some(auth.id),
            if body.wear {
                "dressup.wear"
            } else {
                "dressup.takeoff"
            },
            Some(body.item_id),
        )
        .await;
    Ok(ok(
        serde_json::json!({ "item_id": body.item_id, "wearing": body.wear }),
    ))
}

#[derive(sqlx::FromRow)]
struct OwnedDressup {
    slot: Option<String>,
    kind: String,
    config: serde_json::Value,
    frame_id: Option<i32>,
    wearing: bool,
}

async fn set_other_dressup(
    tx: &mut Tx<'_>,
    uid: i64,
    req: &WearReq,
    item: OwnedDressup,
) -> DomainResult<()> {
    if req.wear {
        sqlx::query(
            "UPDATE user_dressups ud SET wearing = FALSE FROM shop_items si \
             WHERE si.id = ud.item_id AND ud.user_id = $1 AND ud.wearing \
               AND si.kind <> 'avatar_frame' AND si.config->>'slot' = $2",
        )
        .bind(uid)
        .bind(&item.slot)
        .execute(&mut **tx)
        .await
        .map_err(internal)?;
    }
    sqlx::query(
        "UPDATE user_dressups SET wearing = $3 \
         WHERE user_id = $1 AND item_id = $2",
    )
    .bind(uid)
    .bind(req.item_id)
    .bind(req.wear)
    .execute(&mut **tx)
    .await
    .map_err(internal)?;
    let animated = item.kind == "animated_avatar";
    if animated && item.slot.as_deref() == Some("avatar") {
        let url = animated_avatar_url(&item.config);
        if req.wear && url.is_none() {
            return Err(DomainError::Validation(
                "该动态头像未配置图片，请联系管理组".into(),
            ));
        }
        if req.wear || item.wearing {
            sqlx::query(
                "UPDATE users SET avatar_url = $2 WHERE id = $1 \
                 AND ($3 OR avatar_url = $4)",
            )
            .bind(uid)
            .bind(if req.wear { url.as_deref() } else { None })
            .bind(req.wear)
            .bind(&url)
            .execute(&mut **tx)
            .await
            .map_err(internal)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::animated_avatar_url;
    use serde_json::json;
    #[test]
    fn avatar_url_fallback() {
        let f = |v| animated_avatar_url(&v);
        let n = "/avatars/animated/neon_pulse.svg";
        let p = "/avatars/animated/pixel_ring.svg";
        assert_eq!(f(json!({"effect":"neon_pulse"})).as_deref(), Some(n));
        assert_eq!(f(json!({"effect":"pixel_ring"})).as_deref(), Some(p));
        assert_eq!(f(json!({"effect":"../evil"})), None);
        assert_eq!(f(json!({"avatar_url":""})), None);
    }
}
