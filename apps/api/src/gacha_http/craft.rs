//! G31-C 碎片消费三动作（方案 §5）：分解重复卡 / 定向兑换 / 升级。
//! 共同纪律：账本行锁 + 幂等键 + balance_after 连续；分解只减 held 不动
//! lit_at（0232「图鉴只增不减」）；兑换限次走 gacha_exchanges 唯一键
//! （冲突→409），归属当前赛季（0540）；升级满级拒 400，只改卡面与图鉴
//! 权重、不给任何站点经济加成——红线。

use actix_web::{post, web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::dto::ok;
use crate::errors::{DomainError, DomainResult};
use crate::http::require_auth;
use crate::state::AppState;

type Db = web::Data<std::sync::Arc<AppState>>;

#[derive(Deserialize)]
// 会员面「花火花」写口：多带键不静默忽略（P-314 一族）。三口共用本
// 结构，多发一个键旧写法照样化一张（普查见 pt_audit_write_unknown_field）。
#[serde(deny_unknown_fields)]
struct CardReq {
    card_id: i64,
    // 不设 default：缺键直接 400。旧写法 default="" 时校验的是拼接后整串
    // （"gacha:dis:1:" 长度 12），空键也过——与 draw 的 8~120 口径不一致。
    idempotency_key: String,
}

use super::idem::{check_idem, reject_replayed};

/// 「JOIN 不中」的归因：卡在册但没持有 → 400；不在册/已下架 → 404。
async fn not_held_or_gone(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    card_id: i64,
    action: &str,
) -> DomainError {
    let exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM gacha_cards \
         WHERE id = $1 AND enabled)",
    )
    .bind(card_id)
    .fetch_one(&mut **tx)
    .await;
    match exists {
        // 校验串门禁：detail 必须可查表静态句（format! 拼句无法入 tsv）。
        // action 只有三值（调用点写死），映射三条已译句。
        Ok(true) => DomainError::Validation(
            match action {
                "分解" => "未持有该卡，无法分解",
                "兑换" => "未持有该卡，无法兑换",
                _ => "未持有该卡，无法升级",
            }
            .into(),
        ),
        Ok(false) => DomainError::NotFound(card_id),
        Err(e) => DomainError::Internal(e.into()),
    }
}

/// 三动作共用的开事务样板（错误映射一致；clone Arc 换 'static）。
async fn begin_tx(
    state: &Db,
) -> anyhow::Result<sqlx::Transaction<'static, sqlx::Postgres>> {
    Ok(state.repo.db.clone().begin().await?)
}

/// 碎片行锁 + 流水一行 + 余额更新（负 delta 由调用方校验充足）。
async fn shard_move(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    user_id: i64,
    delta: i32,
    kind: &str,
    ref_type: &str,
    ref_id: i64,
    idem: &str,
) -> DomainResult<i32> {
    // 快照行自愈 + 行锁（P-353）：三条消费口共用本函数，而过去只有抽卡路径
    // 会建碎片行；播种取流水净额，形状见 gacha_http/shards.rs。
    let bal = super::shards::lock_shard_balance(tx, user_id).await?;
    // 裸 i32 加减在 release 回绕：delta 取自库列（dupe/synth/lv_cost_each，
    // 内容包写入且无 CHECK），配到 5 亿以上会算出正余额并写出错账。
    let after = bal
        .checked_add(delta)
        .ok_or_else(|| DomainError::Validation("碎片余额溢出".into()))?;
    if after < 0 {
        // 校验串门禁：数值细节走 tracing（响应 detail 保持可查表静态句）
        tracing::warn!(user_id, need = -delta, bal, "碎片不足");
        return Err(DomainError::Validation(
            "碎片不足：碎片余额不够本次操作".into(),
        ));
    }
    sqlx::query(
        "INSERT INTO gacha_shard_ledger (user_id, delta, kind, ref_type, \
         ref_id, idempotency_key, balance_after) \
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(user_id)
    .bind(delta)
    .bind(kind)
    .bind(ref_type)
    .bind(ref_id)
    .bind(idem)
    .bind(after)
    .execute(&mut **tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    sqlx::query(
        "UPDATE gacha_shard_balance SET balance = $2 WHERE user_id = $1",
    )
    .bind(user_id)
    .bind(after)
    .execute(&mut **tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(after)
}

/// POST /gacha/dismantle：分解一张重复卡（held-1，lit_at 不动），按
/// dupe_shards 得碎片。held=1（最后一张）拒 400——图鉴点亮的那张不许化。
#[post("/gacha/dismantle")]
pub(super) async fn gacha_dismantle(
    state: Db,
    req: HttpRequest,
    body: web::Json<CardReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let uid = auth.id;
    let raw = check_idem(&body.idempotency_key)?;
    let idem = format!("gacha:dis:{uid}:{raw}");
    let mut tx = begin_tx(&state).await?;
    // 分解不支持重放语义，防连点双化。
    reject_replayed(&mut tx, &idem, "分解").await?;
    let row: Option<(i32, i32)> = sqlx::query_as(
        "SELECT held, dupe_shards FROM gacha_user_cards uc \
         JOIN gacha_cards c ON c.id = uc.card_id \
         WHERE uc.user_id = $1 AND uc.card_id = $2 FOR UPDATE OF uc",
    )
    .bind(uid)
    .bind(body.card_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((held, dupe)) = row else {
        return Err(not_held_or_gone(&mut tx, body.card_id, "分解").await);
    };
    if held <= 1 {
        return Err(DomainError::Validation(
            "最后一张卡不可分解（图鉴点亮卡）".into(),
        ));
    }
    if dupe <= 0 {
        return Err(DomainError::Validation("该卡未配置分解值".into()));
    }
    sqlx::query(
        "UPDATE gacha_user_cards SET held = held - 1 \
         WHERE user_id = $1 AND card_id = $2",
    )
    .bind(uid)
    .bind(body.card_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let after = shard_move(
        &mut tx,
        uid,
        dupe,
        "dismantle",
        "card",
        body.card_id,
        &idem,
    )
    .await?;
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(serde_json::json!({
        "cardId": body.card_id, "shardsGained": dupe, "shardBalance": after,
    })))
}

/// POST /gacha/exchange：碎片定向兑卡。限次**每卡每赛季一次**——赛季由
/// `site_settings.gacha_season_key` 决定（0540），换 key 即对全体重置，
/// 唯一键 (user_id, card_id, season_key) 兜并发。
#[post("/gacha/exchange")]
pub(super) async fn gacha_exchange(
    state: Db,
    req: HttpRequest,
    body: web::Json<CardReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let uid = auth.id;
    let raw = check_idem(&body.idempotency_key)?;
    let idem = format!("gacha:exc:{uid}:{raw}");
    let mut tx = begin_tx(&state).await?;
    reject_replayed(&mut tx, &idem, "兑换").await?;
    let card: Option<(i32, i32)> = sqlx::query_as(
        "SELECT synth_shards, 1 FROM gacha_cards c \
         WHERE c.id = $1 AND c.enabled",
    )
    .bind(body.card_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((synth, _)) = card else {
        return Err(DomainError::NotFound(body.card_id));
    };
    if synth <= 0 {
        return Err(DomainError::Validation("该卡未开放兑换".into()));
    }
    // 限次先判后扣（审计 C6）：否则重复兑换者看到的是「碎片不足」；并发由唯一键兜底。
    // 限次归属当前赛季（0540 gacha_season_key）：换 key 即对全体重置一次。
    let season = super::season::current_tx(&mut tx).await?;
    let inserted = sqlx::query(
        "INSERT INTO gacha_exchanges (user_id, card_id, season_key, \
         shards_spent) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
    )
    .bind(uid)
    .bind(body.card_id)
    .bind(&season)
    .bind(synth)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    if inserted.rows_affected() == 0 {
        return Err(DomainError::LedgerConflict);
    }
    let after =
        shard_move(&mut tx, uid, -synth, "synth", "card", body.card_id, &idem)
            .await?;
    // 兑换即持有 +1（lit_at 首写）
    sqlx::query(
        "INSERT INTO gacha_user_cards (user_id, card_id, held, lit_at, \
         first_source) VALUES ($1, $2, 1, now(), $3) \
         ON CONFLICT (user_id, card_id) \
         DO UPDATE SET held = gacha_user_cards.held + 1",
    )
    .bind(uid)
    .bind(body.card_id)
    .bind("exchange")
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(serde_json::json!({
        "cardId": body.card_id, "shardsSpent": synth, "shardBalance": after,
    })))
}

/// POST /gacha/levelup：升级（消耗 lv_cost_each × 当前等级；满级拒 400）。
#[post("/gacha/levelup")]
pub(super) async fn gacha_levelup(
    state: Db,
    req: HttpRequest,
    body: web::Json<CardReq>,
) -> DomainResult<HttpResponse> {
    let auth = require_auth(&req, &state).await?;
    let uid = auth.id;
    let raw = check_idem(&body.idempotency_key)?;
    let idem = format!("gacha:lv:{uid}:{raw}");
    let mut tx = begin_tx(&state).await?;
    reject_replayed(&mut tx, &idem, "升级").await?;
    let row: Option<(i32, i32, i32)> = sqlx::query_as(
        "SELECT c.lv_max::int, uc.lv::int, c.lv_cost_each \
         FROM gacha_user_cards uc JOIN gacha_cards c ON c.id = uc.card_id \
         WHERE uc.user_id = $1 AND uc.card_id = $2 FOR UPDATE OF uc",
    )
    .bind(uid)
    .bind(body.card_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    let Some((lv_max, lv, cost_each)) = row else {
        return Err(not_held_or_gone(&mut tx, body.card_id, "升级").await);
    };
    if lv >= lv_max {
        return Err(DomainError::Validation("已满级".into()));
    }
    let cost = cost_each.saturating_mul(lv).max(0);
    let after =
        shard_move(&mut tx, uid, -cost, "levelup", "card", body.card_id, &idem)
            .await?;
    sqlx::query(
        "UPDATE gacha_user_cards SET lv = lv + 1 \
         WHERE user_id = $1 AND card_id = $2",
    )
    .bind(uid)
    .bind(body.card_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| DomainError::Internal(e.into()))?;
    tx.commit()
        .await
        .map_err(|e| DomainError::Internal(e.into()))?;
    Ok(ok(serde_json::json!({
        "cardId": body.card_id, "lv": lv + 1, "lvMax": lv_max,
        "shardsSpent": cost, "shardBalance": after,
    })))
}
